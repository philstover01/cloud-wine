// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AiProvider, ResearchResult } from "@/lib/ai";
import { createStubProvider } from "@/lib/ai/stub";
import { addBottle, addResearch, createWine, listResearch, listResearchOverrides } from "@/lib/db";
import {
  NO_OWN_DATES,
  checkOrder,
  clearOwnDates,
  getOwnDates,
  parseOwnDateChanges,
  setOwnDates,
  windowInForce,
} from "@/lib/research/override";
import { getCurrentResearch, researchAndStore } from "@/lib/research/pipeline";
import { isResearchQueued, queueResearch, queueResearchForCellar, stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
import { researchReport } from "@/lib/research/report";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

// Every wine and research answer here is invented for these tests.

let temp: TempDatabase;
let clock: () => Date;
beforeEach(() => {
  temp = openTempDatabase();
  clock = tickingClock();
});
afterEach(async () => {
  await whenResearchIdle();
  stopResearchQueue();
  temp.cleanup();
});

const stub = createStubProvider();
const answer = (changes: Partial<ResearchResult> = {}): ResearchResult => ({
  readyFrom: 2027,
  peak: 2030,
  drinkBy: 2034,
  rung: 3,
  confidence: "low",
  reason: "A sample reason written for this test.",
  sources: [],
  origin: null,
  ...changes,
});
/** A provider that gives these answers in turn, then repeats the last. */
function answering(...answers: ResearchResult[]): AiProvider & { asked: number } {
  const provider = {
    ...stub,
    asked: 0,
    researchWine: async () => answers[Math.min(provider.asked++, answers.length - 1)],
  };
  return provider;
}
const newWine = (name = "Larkspur Hill Syrah") => createWine(temp.db, { producer: "Larkspur Hill", name, vintage: 2022 }, clock);
const today = new Date(2026, 6, 1);
const current = (wineId: number, on = today) => getCurrentResearch(temp.db, wineId, on);

describe("windowInForce", () => {
  const researched = { readyFrom: 2027, peak: 2030, drinkBy: 2034 };

  it("is the researched window when nothing is set by hand", () => {
    expect(windowInForce(researched, null)).toEqual({
      window: researched,
      own: { readyFrom: false, peak: false, drinkBy: false },
    });
    expect(windowInForce(researched, NO_OWN_DATES).window).toEqual(researched);
  });

  it("a date set by hand stands in for the researched one, and only that date is marked", () => {
    expect(windowInForce(researched, { readyFrom: null, peak: null, drinkBy: 2040 })).toEqual({
      window: { readyFrom: 2027, peak: 2030, drinkBy: 2040 },
      own: { readyFrom: false, peak: false, drinkBy: true },
    });
  });

  it("works with no research at all, and fills a date the research could not give", () => {
    expect(windowInForce(null, { readyFrom: 2028, peak: null, drinkBy: null })).toEqual({
      window: { readyFrom: 2028, peak: null, drinkBy: null },
      own: { readyFrom: true, peak: false, drinkBy: false },
    });
    expect(windowInForce({ ...researched, peak: null }, { readyFrom: null, peak: 2031, drinkBy: null }).window.peak).toBe(2031);
    expect(windowInForce(null, null).window).toEqual({ readyFrom: null, peak: null, drinkBy: null });
  });
});

describe("parseOwnDateChanges", () => {
  it("takes years to set, nulls to clear, and leaves missing dates out", () => {
    expect(parseOwnDateChanges({ drinkBy: 2040, peak: null, somethingElse: 1 })).toEqual({
      ok: true,
      changes: { drinkBy: 2040, peak: null },
    });
    expect(parseOwnDateChanges({})).toEqual({ ok: true, changes: {} });
    expect(parseOwnDateChanges(null)).toEqual({ ok: true, changes: {} });
    expect(parseOwnDateChanges([2040])).toEqual({ ok: true, changes: {} });
  });

  it.each([["2040"], [2040.5], [true], [{}], [Number.NaN]])("refuses %j as a year", (value) => {
    expect(parseOwnDateChanges({ drinkBy: value })).toEqual({ ok: false, errors: { drinkBy: "Give a year, like 2031." } });
  });

  it("refuses years outside 1800 to 2200, each date on its own", () => {
    expect(parseOwnDateChanges({ readyFrom: 1799, peak: 1800, drinkBy: 2201 })).toEqual({
      ok: false,
      errors: {
        readyFrom: "The year should be between 1800 and 2200.",
        drinkBy: "The year should be between 1800 and 2200.",
      },
    });
    expect(parseOwnDateChanges({ readyFrom: 1800, drinkBy: 2200 })).toMatchObject({ ok: true });
  });
});

describe("checkOrder", () => {
  it("blames the date being set, whichever side it is on", () => {
    expect(checkOrder({ readyFrom: 2027, peak: 2030, drinkBy: 2026 }, { drinkBy: 2026 })).toEqual({
      drinkBy: "That is before the ready-from year, 2027.",
    });
    expect(checkOrder({ readyFrom: 2035, peak: 2030, drinkBy: 2034 }, { readyFrom: 2035 })).toEqual({
      readyFrom: "That is after the peak year, 2030.",
    });
    expect(checkOrder({ readyFrom: 2027, peak: 2036, drinkBy: 2034 }, { peak: 2036 })).toEqual({
      peak: "That is after the drink-by year, 2034.",
    });
  });

  it("allows equal years, missing dates, and dates this change did not set", () => {
    expect(checkOrder({ readyFrom: 2030, peak: 2030, drinkBy: 2030 }, { peak: 2030 })).toEqual({});
    expect(checkOrder({ readyFrom: null, peak: 2030, drinkBy: null }, { peak: 2030 })).toEqual({});
    // Already out of order before this change, which only clears a date.
    expect(checkOrder({ readyFrom: 2040, peak: 2030, drinkBy: 2034 }, { drinkBy: null })).toEqual({});
  });
});

describe("dates set by hand", () => {
  it("take precedence over the research, date by date, and are marked as the person's own", async () => {
    const wine = newWine();
    await researchAndStore(temp.db, wine.id, { provider: answering(answer()), clock });

    const set = setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { createdBy: "member-1", clock });

    expect(set).toEqual({ ok: true, changed: true, own: { readyFrom: null, peak: null, drinkBy: 2040 } });
    expect(current(wine.id)).toMatchObject({
      window: { readyFrom: 2027, peak: 2030, drinkBy: 2040 },
      own: { readyFrom: false, peak: false, drinkBy: true },
      // The research keeps the dates it found.
      research: { readyFrom: 2027, peak: 2030, drinkBy: 2034, overridden: false },
    });
    expect(listResearchOverrides(temp.db, wine.id)[0]).toMatchObject({ drinkBy: 2040, createdBy: "member-1" });
  });

  it("decide the status", async () => {
    const wine = newWine();
    await researchAndStore(temp.db, wine.id, { provider: answering(answer({ readyFrom: 2020, peak: 2022, drinkBy: 2024 })), clock });
    expect(current(wine.id).status).toBe("past");

    setOwnDates(temp.db, wine.id, { drinkBy: 2032 }, { clock });
    expect(current(wine.id).status).toBe("ready");

    clearOwnDates(temp.db, wine.id, { clock });
    expect(current(wine.id).status).toBe("past");
  });

  it("can be set one after another, each change leaving the others alone", async () => {
    const wine = newWine();
    await researchAndStore(temp.db, wine.id, { provider: answering(answer()), clock });

    setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock });
    setOwnDates(temp.db, wine.id, { readyFrom: 2025 }, { clock });
    setOwnDates(temp.db, wine.id, { drinkBy: 2041 }, { clock });

    expect(getOwnDates(temp.db, wine.id)).toEqual({ readyFrom: 2025, peak: null, drinkBy: 2041 });
    expect(current(wine.id).window).toEqual({ readyFrom: 2025, peak: 2030, drinkBy: 2041 });
  });

  it("survive a re-run: the new research comes in, the person's date stays", async () => {
    const wine = newWine();
    const provider = answering(answer(), answer({ readyFrom: 2028, peak: 2031, drinkBy: 2036, reason: "A second look." }));
    await researchAndStore(temp.db, wine.id, { provider, clock });
    setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock });

    queueResearch(temp.db, [wine.id], { provider, clock, again: true });
    await whenResearchIdle();

    expect(current(wine.id)).toMatchObject({
      research: { reason: "A second look.", drinkBy: 2036 },
      window: { readyFrom: 2028, peak: 2031, drinkBy: 2040 },
      own: { readyFrom: false, peak: false, drinkBy: true },
    });
  });

  it("survive even when a re-run happens to agree, and then moves on", async () => {
    const wine = newWine();
    const provider = answering(answer(), answer({ drinkBy: 2040 }), answer({ drinkBy: 2037 }));
    await researchAndStore(temp.db, wine.id, { provider, clock });
    setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock });

    await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(current(wine.id).own.drinkBy).toBe(true);
    await researchAndStore(temp.db, wine.id, { provider, clock });

    expect(current(wine.id)).toMatchObject({ window: { drinkBy: 2040 }, own: { drinkBy: true }, research: { drinkBy: 2037 } });
  });

  it("clearing one date goes back to the latest research for it and keeps the others", async () => {
    const wine = newWine();
    const provider = answering(answer(), answer({ readyFrom: 2028, peak: 2031, drinkBy: 2036 }));
    await researchAndStore(temp.db, wine.id, { provider, clock });
    setOwnDates(temp.db, wine.id, { readyFrom: 2025, drinkBy: 2040 }, { clock });
    await researchAndStore(temp.db, wine.id, { provider, clock });

    const cleared = setOwnDates(temp.db, wine.id, { drinkBy: null }, { clock });

    expect(cleared).toMatchObject({ ok: true, changed: true });
    expect(current(wine.id)).toMatchObject({
      window: { readyFrom: 2025, peak: 2031, drinkBy: 2036 },
      own: { readyFrom: true, peak: false, drinkBy: false },
    });
  });

  it("clearing everything goes back to the research, and what was set is still on record", async () => {
    const wine = newWine();
    await researchAndStore(temp.db, wine.id, { provider: answering(answer()), clock });
    setOwnDates(temp.db, wine.id, { readyFrom: 2025, drinkBy: 2040 }, { createdBy: "member-1", clock });

    const cleared = clearOwnDates(temp.db, wine.id, { createdBy: "member-2", clock });

    expect(cleared).toEqual({ ok: true, changed: true, own: NO_OWN_DATES });
    expect(current(wine.id)).toMatchObject({
      window: { readyFrom: 2027, peak: 2030, drinkBy: 2034 },
      own: { readyFrom: false, peak: false, drinkBy: false },
    });
    expect(listResearchOverrides(temp.db, wine.id)).toMatchObject([
      { readyFrom: null, peak: null, drinkBy: null, createdBy: "member-2" },
      { readyFrom: 2025, peak: null, drinkBy: 2040, createdBy: "member-1" },
    ]);
  });

  it("a cleared date does not come back on the next re-run", async () => {
    const wine = newWine();
    const provider = answering(answer(), answer({ drinkBy: 2036 }));
    await researchAndStore(temp.db, wine.id, { provider, clock });
    setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock });
    clearOwnDates(temp.db, wine.id, { clock });

    await researchAndStore(temp.db, wine.id, { provider, clock });

    expect(current(wine.id)).toMatchObject({ window: { drinkBy: 2036 }, own: { drinkBy: false } });
  });

  it("a change that changes nothing stores nothing", async () => {
    const wine = newWine();
    expect(clearOwnDates(temp.db, wine.id, { clock })).toMatchObject({ ok: true, changed: false });
    setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock });

    expect(setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock })).toMatchObject({ ok: true, changed: false });
    expect(setOwnDates(temp.db, wine.id, { peak: null }, { clock })).toMatchObject({ ok: true, changed: false });
    expect(setOwnDates(temp.db, wine.id, {}, { clock })).toMatchObject({ ok: true, changed: false });

    expect(listResearchOverrides(temp.db, wine.id)).toHaveLength(1);
  });

  it("can be set on a wine that has no research, and the research then fills the rest", async () => {
    const wine = newWine();
    setOwnDates(temp.db, wine.id, { drinkBy: 2029 }, { clock });
    expect(current(wine.id)).toMatchObject({
      research: null,
      window: { readyFrom: null, peak: null, drinkBy: 2029 },
      own: { drinkBy: true },
      status: "ready",
    });

    // A date set by hand is not research: the wine is still researched when its turn comes.
    queueResearch(temp.db, [wine.id], { provider: answering(answer()), clock });
    await whenResearchIdle();

    expect(current(wine.id)).toMatchObject({ window: { readyFrom: 2027, peak: 2030, drinkBy: 2029 }, status: "hold" });
  });

  it("a date on the wrong side of the others is refused and nothing is stored", async () => {
    const wine = newWine();
    await researchAndStore(temp.db, wine.id, { provider: answering(answer()), clock });

    expect(setOwnDates(temp.db, wine.id, { drinkBy: 2026 }, { clock })).toEqual({
      ok: false,
      errors: { drinkBy: "That is before the ready-from year, 2027." },
    });
    // Both dates moved together are fine.
    expect(setOwnDates(temp.db, wine.id, { readyFrom: 2020, peak: 2022, drinkBy: 2026 }, { clock })).toMatchObject({ ok: true });
    // Measured against the person's own dates where they have set them.
    expect(setOwnDates(temp.db, wine.id, { peak: 2019 }, { clock })).toEqual({
      ok: false,
      errors: { peak: "That is before the ready-from year, 2020." },
    });
    expect(listResearchOverrides(temp.db, wine.id)).toHaveLength(1);
  });

  it("research that later disagrees does not undo a person's date, and clearing is still allowed", async () => {
    const wine = newWine();
    const provider = answering(answer(), answer({ readyFrom: 2042, peak: 2045, drinkBy: 2050 }));
    await researchAndStore(temp.db, wine.id, { provider, clock });
    setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock });
    await researchAndStore(temp.db, wine.id, { provider, clock });

    expect(current(wine.id).window).toEqual({ readyFrom: 2042, peak: 2045, drinkBy: 2040 });
    expect(setOwnDates(temp.db, wine.id, { drinkBy: null }, { clock })).toMatchObject({ ok: true, changed: true });
    expect(current(wine.id).window.drinkBy).toBe(2050);
  });

  it("one wine's dates are never another's", async () => {
    const a = newWine();
    const b = newWine("Larkspur Hill Viognier");
    setOwnDates(temp.db, a.id, { drinkBy: 2040 }, { clock });
    expect(getOwnDates(temp.db, b.id)).toEqual(NO_OWN_DATES);
  });
});

describe("research history", () => {
  it("every run adds a result, newest first, and none is changed by a later run or by dates set by hand", async () => {
    const wine = newWine();
    const provider = answering(
      answer({ reason: "First look." }),
      answer({ reason: "Second look.", drinkBy: 2036 }),
      answer({ reason: "Third look.", drinkBy: 2038 }),
    );
    await researchAndStore(temp.db, wine.id, { provider, createdBy: "member-1", clock });
    const first = listResearch(temp.db, wine.id)[0];
    setOwnDates(temp.db, wine.id, { drinkBy: 2040 }, { clock });

    queueResearch(temp.db, [wine.id], { provider, createdBy: "member-2", clock, again: true });
    await whenResearchIdle();
    queueResearch(temp.db, [wine.id], { provider, createdBy: "member-2", clock, again: true });
    await whenResearchIdle();

    const history = listResearch(temp.db, wine.id);
    expect(history.map((r) => [r.reason, r.drinkBy, r.createdBy])).toEqual([
      ["Third look.", 2038, "member-2"],
      ["Second look.", 2036, "member-2"],
      ["First look.", 2034, "member-1"],
    ]);
    expect(history[2]).toEqual(first);

    const report = researchReport(temp.db, wine.id, today);
    expect(report.history.map((r) => r.reason)).toEqual(["Third look.", "Second look.", "First look."]);
    expect(report.research).toEqual(report.history[0]);
    expect(report.history[0]).not.toHaveProperty("createdBy");
    expect(report).toMatchObject({ window: { drinkBy: 2040 }, own: { drinkBy: true }, researching: false });
  });

  it("a re-run that fails leaves the history and the window as they were", async () => {
    const wine = newWine();
    await researchAndStore(temp.db, wine.id, { provider: answering(answer()), clock });
    const failing: AiProvider = {
      ...stub,
      researchWine: async () => {
        throw new Error("Nothing came back.");
      },
    };
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => logged.push(args);
    try {
      queueResearch(temp.db, [wine.id], { provider: failing, clock, again: true });
      await whenResearchIdle();
    } finally {
      console.error = original;
    }

    expect(logged).toHaveLength(1);
    expect(listResearch(temp.db, wine.id)).toHaveLength(1);
    expect(current(wine.id).window).toEqual({ readyFrom: 2027, peak: 2030, drinkBy: 2034 });
  });

  it("without `again`, a wine that has research is left alone", async () => {
    const wine = newWine();
    const provider = answering(answer());
    await researchAndStore(temp.db, wine.id, { provider, clock });

    expect(queueResearch(temp.db, [wine.id], { provider, clock })).toBe(1);
    await whenResearchIdle();

    expect(provider.asked).toBe(1);
  });
});

describe("researching the whole cellar again", () => {
  it("queues every wine with a bottle in the cellar, researched or not, and no others", async () => {
    const researched = newWine("Larkspur Hill Syrah");
    const fresh = newWine("Larkspur Hill Viognier");
    const drunk = newWine("Larkspur Hill Rosé");
    const noBottles = newWine("Larkspur Hill Grenache");
    addResearch(temp.db, { wineId: researched.id, rung: 4, confidence: "low", reason: "An earlier look." }, clock);
    addResearch(temp.db, { wineId: drunk.id, rung: 4, confidence: "low", reason: "An earlier look." }, clock);
    addBottle(temp.db, { wineId: researched.id }, clock);
    addBottle(temp.db, { wineId: researched.id }, clock);
    addBottle(temp.db, { wineId: fresh.id }, clock);
    addBottle(temp.db, { wineId: drunk.id, status: "consumed" }, clock);
    setOwnDates(temp.db, researched.id, { drinkBy: 2040 }, { clock });
    const provider = answering(answer({ reason: "A fresh look." }));

    const queued = queueResearchForCellar(temp.db, { provider, createdBy: "member-1", clock });

    expect(queued).toBe(2);
    expect(isResearchQueued(temp.db, researched.id)).toBe(true);
    expect(isResearchQueued(temp.db, drunk.id)).toBe(false);
    await whenResearchIdle();

    expect(listResearch(temp.db, researched.id).map((r) => r.reason)).toEqual(["A fresh look.", "An earlier look."]);
    expect(listResearch(temp.db, fresh.id).map((r) => r.reason)).toEqual(["A fresh look."]);
    expect(listResearch(temp.db, drunk.id)).toHaveLength(1);
    expect(listResearch(temp.db, noBottles.id)).toHaveLength(0);
    expect(listResearch(temp.db, fresh.id)[0].createdBy).toBe("member-1");
    expect(current(researched.id)).toMatchObject({ window: { drinkBy: 2040 }, own: { drinkBy: true } });
  });

  it("asked twice in a row, each wine waits once", async () => {
    const wine = newWine();
    addBottle(temp.db, { wineId: wine.id }, clock);
    const provider = answering(answer());

    expect(queueResearchForCellar(temp.db, { provider, clock })).toBe(1);
    expect(queueResearchForCellar(temp.db, { provider, clock })).toBe(0);
    await whenResearchIdle();

    expect(provider.asked).toBe(1);
  });

  it("an empty cellar queues nothing", () => {
    expect(queueResearchForCellar(temp.db, { provider: answering(answer()) })).toBe(0);
  });
});
