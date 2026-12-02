// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiRateLimitError, type AiProvider, type ResearchResult, type WineDetails } from "@/lib/ai";
import { STUB_FIXTURES, createStubProvider } from "@/lib/ai/stub";
import { addBottle, addResearch, createWine, getLatestResearch, getWine, listResearch } from "@/lib/db";
import { getCurrentResearch, researchAndStore, wineDetails } from "@/lib/research/pipeline";
import { isResearchQueued, queueResearch, queueResearchForNewWines, stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(async () => {
  await whenResearchIdle();
  stopResearchQueue();
  vi.restoreAllMocks();
  temp.cleanup();
});

const fixture = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!;
const stub = createStubProvider();

/** A provider whose research answers are whatever the test says. */
function providerAnswering(answer: (wine: WineDetails) => Promise<ResearchResult>): AiProvider & { asked: WineDetails[] } {
  const asked: WineDetails[] = [];
  return {
    ...stub,
    asked,
    researchWine: async (wine) => {
      asked.push(wine);
      return answer(wine);
    },
  };
}

const result = (changes: Partial<ResearchResult> = {}): ResearchResult => ({
  readyFrom: 2027,
  peak: 2030,
  drinkBy: 2034,
  rung: 3,
  confidence: "low",
  reason: "A sample reason written for this test.",
  sources: [{ title: "Sample source", url: "https://example.com/cloud-wine-test/sample" }],
  origin: null,
  ...changes,
});

describe("researchAndStore", () => {
  it("stores the window, rung, confidence, reason and sources, and who asked", async () => {
    const { label, research } = fixture("trois-merles-gevrey-2019");
    const wine = createWine(temp.db, label);

    const stored = await researchAndStore(temp.db, wine.id, { provider: stub, createdBy: "member-1" });

    expect(stored).toMatchObject({
      wineId: wine.id,
      readyFrom: research.readyFrom,
      peak: research.peak,
      drinkBy: research.drinkBy,
      rung: research.rung,
      confidence: research.confidence,
      reason: research.reason,
      sources: research.sources,
      overridden: false,
      createdBy: "member-1",
    });
    // And it can be read back.
    expect(getLatestResearch(temp.db, wine.id)).toEqual(stored);
  });

  it("stores every rung of the ladder from the stub", async () => {
    const rungs = new Set<number>();
    for (const { label, research } of STUB_FIXTURES) {
      const wine = createWine(temp.db, label);
      const stored = await researchAndStore(temp.db, wine.id, { provider: stub });
      expect(stored?.rung).toBe(research.rung);
      rungs.add(research.rung);
    }
    expect([...rungs].sort()).toEqual([1, 2, 3, 4]);
  });

  it("asks about the wine as it is on the list", async () => {
    const { label } = fixture("vennaro-barolo-2016");
    const wine = createWine(temp.db, label);
    const provider = providerAnswering(async () => result());

    await researchAndStore(temp.db, wine.id, { provider });

    expect(provider.asked).toEqual([label]);
    expect(wineDetails(getWine(temp.db, wine.id)!)).toEqual(label);
  });

  it("stores a result with no dates", async () => {
    const wine = createWine(temp.db, { producer: "Cantina Ombrosa", name: "Bianco" });
    const provider = providerAnswering(async () => result({ readyFrom: null, peak: null, drinkBy: null, sources: [] }));

    const stored = await researchAndStore(temp.db, wine.id, { provider });

    expect(stored).toMatchObject({ readyFrom: null, peak: null, drinkBy: null, sources: [], createdBy: null });
    expect(getCurrentResearch(temp.db, wine.id).status).toBeNull();
  });

  it("does nothing for a wine that is not on the list", async () => {
    const provider = providerAnswering(async () => result());
    expect(await researchAndStore(temp.db, 999, { provider })).toBeUndefined();
    expect(provider.asked).toHaveLength(0);
  });

  it("stores nothing when the provider fails, and says so", async () => {
    const wine = createWine(temp.db, fixture("penalara-rioja-2017").label);
    const provider = providerAnswering(async () => {
      throw new AiRateLimitError("Slow down.", 30);
    });

    await expect(researchAndStore(temp.db, wine.id, { provider })).rejects.toBeInstanceOf(AiRateLimitError);
    expect(listResearch(temp.db, wine.id)).toHaveLength(0);
  });
});

describe("the research in force", () => {
  it("a wine with no research has none, and no status", () => {
    const wine = createWine(temp.db, fixture("penalara-rioja-2017").label);
    expect(getCurrentResearch(temp.db, wine.id, new Date(2026, 5, 1))).toEqual({
      research: null,
      status: null,
      window: { readyFrom: null, peak: null, drinkBy: null },
      own: { readyFrom: false, peak: false, drinkBy: false },
    });
  });

  it("the latest research wins, and earlier results are kept", async () => {
    const clock = tickingClock();
    const wine = createWine(temp.db, fixture("penalara-rioja-2017").label, clock);
    const answers = [result({ drinkBy: 2028, reason: "First look." }), result({ drinkBy: 2040, reason: "Second look." })];
    const provider = providerAnswering(async () => answers.shift()!);

    const first = await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(getCurrentResearch(temp.db, wine.id, new Date(2029, 5, 1))).toMatchObject({
      research: { id: first!.id, reason: "First look." },
      status: "past",
    });

    const second = await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(getCurrentResearch(temp.db, wine.id, new Date(2029, 5, 1))).toMatchObject({
      research: { id: second!.id, reason: "Second look.", drinkBy: 2040 },
      status: "peak",
    });
    expect(listResearch(temp.db, wine.id).map((r) => r.reason)).toEqual(["Second look.", "First look."]);
  });

  it("the latest wins even when two results carry the same timestamp", () => {
    const frozen = () => new Date("2026-12-01T12:00:00.000Z");
    const wine = createWine(temp.db, fixture("penalara-rioja-2017").label, frozen);
    const base = { wineId: wine.id, rung: 4 as const, confidence: "low" as const };
    addResearch(temp.db, { ...base, reason: "Earlier." }, frozen);
    const later = addResearch(temp.db, { ...base, reason: "Later." }, frozen);

    expect(getCurrentResearch(temp.db, wine.id).research?.id).toBe(later.id);
  });

  it("one wine's research is never another's", async () => {
    const a = createWine(temp.db, fixture("trois-merles-gevrey-2019").label);
    const b = createWine(temp.db, fixture("casa-lumera-rose-2024").label);
    await researchAndStore(temp.db, a.id, { provider: stub });

    expect(getCurrentResearch(temp.db, b.id).research).toBeNull();
    expect(getCurrentResearch(temp.db, a.id).research?.wineId).toBe(a.id);
  });

  it("derives the status from the stored dates and the day asked about", async () => {
    // Ready from 2026, peak 2030, drink by 2036.
    const wine = createWine(temp.db, fixture("trois-merles-gevrey-2019").label);
    await researchAndStore(temp.db, wine.id, { provider: stub });

    const statusIn = (year: number) => getCurrentResearch(temp.db, wine.id, new Date(year, 6, 1)).status;
    expect([2025, 2027, 2030, 2036, 2037].map(statusIn)).toEqual(["hold", "ready", "peak", "drink_up", "past"]);
  });
});

describe("the research queue", () => {
  it("returns at once and researches in the background", async () => {
    const wine = createWine(temp.db, fixture("lindenhof-riesling-2021").label);

    queueResearch(temp.db, [wine.id], { provider: stub, createdBy: "member-1" });

    expect(isResearchQueued(temp.db, wine.id)).toBe(true);
    expect(getLatestResearch(temp.db, wine.id)).toBeUndefined();
    await whenResearchIdle();
    expect(isResearchQueued(temp.db, wine.id)).toBe(false);
    expect(getLatestResearch(temp.db, wine.id)).toMatchObject({ rung: 1, createdBy: "member-1" });
  });

  it("researches one wine at a time, in the order queued", async () => {
    const wines = ["marvao-douro-2020", "tidewater-pinot-2021", "alamos-altos-malbec-2021"].map((id) =>
      createWine(temp.db, fixture(id).label),
    );
    let running = 0;
    let most = 0;
    const provider = providerAnswering(async (wine) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running--;
      return stub.researchWine(wine);
    });

    queueResearch(temp.db, wines.map((w) => w.id), { provider });
    await whenResearchIdle();

    expect(most).toBe(1);
    expect(provider.asked.map((w) => w.producer)).toEqual(wines.map((w) => w.producer));
    for (const wine of wines) expect(listResearch(temp.db, wine.id)).toHaveLength(1);
  });

  it("does not queue a waiting wine twice", async () => {
    const wine = createWine(temp.db, fixture("marvao-douro-2020").label);
    const provider = providerAnswering(async () => result());

    queueResearch(temp.db, [wine.id, wine.id], { provider });
    queueResearch(temp.db, [wine.id], { provider });
    await whenResearchIdle();

    expect(provider.asked).toHaveLength(1);
    expect(listResearch(temp.db, wine.id)).toHaveLength(1);
  });

  it("skips a wine that already has research when its turn comes", async () => {
    const wine = createWine(temp.db, fixture("marvao-douro-2020").label);
    addResearch(temp.db, { wineId: wine.id, rung: 4, confidence: "low", reason: "Already looked into." });
    const provider = providerAnswering(async () => result());

    queueResearch(temp.db, [wine.id], { provider });
    await whenResearchIdle();

    expect(provider.asked).toHaveLength(0);
    expect(listResearch(temp.db, wine.id)).toHaveLength(1);
  });

  it("a failure is logged, stores nothing and does not stop the next wine", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = createWine(temp.db, fixture("marvao-douro-2020").label);
    const fine = createWine(temp.db, fixture("tidewater-pinot-2021").label);
    const provider = providerAnswering(async (wine) => {
      if (wine.producer === failing.producer) throw new Error("Nothing came back.");
      return result();
    });

    queueResearch(temp.db, [failing.id, fine.id], { provider });
    await whenResearchIdle();

    expect(listResearch(temp.db, failing.id)).toHaveLength(0);
    expect(listResearch(temp.db, fine.id)).toHaveLength(1);
    expect(logged).toHaveBeenCalledWith(`Research failed for wine ${failing.id}:`, "Nothing came back.");
    // It stays in line to be tried again later (tests/research/queue.test.ts) …
    expect(isResearchQueued(temp.db, failing.id)).toBe(true);
    expect(isResearchQueued(temp.db, fine.id)).toBe(false);

    // … and asking again researches it at once.
    provider.researchWine = async () => result({ reason: "Second try." });
    queueResearch(temp.db, [failing.id], { provider, again: true });
    await whenResearchIdle();
    expect(getLatestResearch(temp.db, failing.id)?.reason).toBe("Second try.");
  });

  it("a wine removed while it waits is skipped quietly", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const provider = providerAnswering(async () => result());

    queueResearch(temp.db, [12345], { provider });
    await whenResearchIdle();

    expect(provider.asked).toHaveLength(0);
    expect(logged).not.toHaveBeenCalled();
  });

  it("queues only wines that are new to the list", async () => {
    const fresh = createWine(temp.db, fixture("marvao-douro-2020").label);
    const known = createWine(temp.db, fixture("tidewater-pinot-2021").label);
    const again = createWine(temp.db, fixture("alamos-altos-malbec-2021").label);
    addBottle(temp.db, { wineId: fresh.id });
    const provider = providerAnswering(async () => result());

    queueResearchForNewWines(
      temp.db,
      [
        { wine: fresh, matched: false, alreadySaved: false },
        { wine: fresh, matched: true, alreadySaved: false }, // the second bottle of the same new wine
        { wine: known, matched: true, alreadySaved: false },
        { wine: again, matched: false, alreadySaved: true }, // the same photo saved twice
      ],
      { provider },
    );
    await whenResearchIdle();

    expect(provider.asked.map((w) => w.producer)).toEqual([fresh.producer]);
  });
});
