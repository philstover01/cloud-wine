// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProvider, ResearchResult } from "@/lib/ai";
import { createStubProvider } from "@/lib/ai/stub";
import { cellarInventory } from "@/lib/cellar/inventory";
import { addBottle, createWine } from "@/lib/db";
import { queueResearch, stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
import { researchReport } from "@/lib/research/report";
import { isUnderWay, researchStateOf } from "@/lib/research/state";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

// Every wine and research answer here is invented for these tests.

let temp: TempDatabase;
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  temp = openTempDatabase();
});
afterEach(async () => {
  await whenResearchIdle();
  stopResearchQueue();
  temp.cleanup();
  vi.restoreAllMocks();
});

const answer: ResearchResult = {
  readyFrom: 2027,
  peak: 2030,
  drinkBy: 2034,
  rung: 3,
  confidence: "medium",
  reason: "Made up for a test.",
  sources: [],
  origin: null,
};

function wine(producer: string) {
  const made = createWine(temp.db, { producer, name: "Estate", vintage: 2021 });
  addBottle(temp.db, { wineId: made.id });
  return made.id;
}

/** A provider whose research waits until the test lets it go, or fails with the named error. */
function heldProvider() {
  let release: (result: ResearchResult | Error) => void = () => {};
  const next = () =>
    new Promise<ResearchResult>((resolve, reject) => {
      release = (result) => (result instanceof Error ? reject(result) : resolve(result));
    });
  const provider: AiProvider = { ...createStubProvider(), researchWine: () => next() };
  return { provider, release: (result: ResearchResult | Error) => release(result) };
}

const named = (name: string) => Object.assign(new Error("Made up for a test."), { name });
const stateOf = (id: number) => researchReport(temp.db, id).state;
const inCellar = (id: number) => cellarInventory(temp.db).find((one) => one.id === id)?.research;
/** Lets the queue get as far as it can without the held answer. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("researchStateOf", () => {
  it("goes by the wine's job first, then by whether there is research", () => {
    expect(researchStateOf(undefined, false, false)).toBe("none");
    expect(researchStateOf(undefined, true, false)).toBe("done");
    expect(researchStateOf("done", true, false)).toBe("done");
    expect(researchStateOf("waiting", false, false)).toBe("queued");
    expect(researchStateOf("waiting", true, true)).toBe("paused");
    expect(researchStateOf("running", false, true)).toBe("running");
    expect(researchStateOf("failed", true, false)).toBe("failed");
  });

  it("counts waiting, running and paused as under way", () => {
    expect(["none", "queued", "running", "paused", "done", "failed"].filter((state) => isUnderWay(state as never))).toEqual([
      "queued",
      "running",
      "paused",
    ]);
  });
});

describe("a wine's research state, in its report and on the cellar list", () => {
  it("is none before anything is asked", () => {
    const id = wine("Quiet Acre");
    expect(stateOf(id)).toBe("none");
    expect(inCellar(id)).toBe("none");
    expect(researchReport(temp.db, id).paused).toBeNull();
  });

  it("goes from queued to running to done", async () => {
    const first = wine("First Field");
    const second = wine("Second Slope");
    const held = heldProvider();
    queueResearch(temp.db, [first, second], { provider: held.provider });
    expect([stateOf(first), stateOf(second)]).toEqual(["queued", "queued"]);

    await settle();
    expect([stateOf(first), stateOf(second)]).toEqual(["running", "queued"]);
    expect([inCellar(first), inCellar(second)]).toEqual(["running", "queued"]);

    held.release(answer);
    await settle();
    expect([stateOf(first), stateOf(second)]).toEqual(["done", "running"]);
    expect(researchReport(temp.db, first).research).toMatchObject({ drinkBy: 2034, confidence: "medium" });

    held.release(answer);
    await whenResearchIdle();
    expect([inCellar(first), inCellar(second)]).toEqual(["done", "done"]);
  });

  it("is failed when the research is given up on, and running again once someone tries again", async () => {
    const id = wine("Stony Rise");
    const held = heldProvider();
    queueResearch(temp.db, [id], { provider: held.provider });
    await settle();
    held.release(named("AiUnsupportedError"));
    await whenResearchIdle();
    expect(stateOf(id)).toBe("failed");
    expect(inCellar(id)).toBe("failed");
    expect(researchReport(temp.db, id).researching).toBe(false);

    queueResearch(temp.db, [id], { again: true });
    await settle();
    expect(stateOf(id)).toBe("running");
    held.release(answer);
    await whenResearchIdle();
    expect(stateOf(id)).toBe("done");
  });

  it("is paused, with the reason, while the whole queue has stopped", async () => {
    const id = wine("Low Meadow");
    const held = heldProvider();
    queueResearch(temp.db, [id], { provider: held.provider });
    await settle();
    held.release(named("AiSignInRequiredError"));
    await whenResearchIdle();

    expect(researchReport(temp.db, id)).toMatchObject({ state: "paused", paused: "sign_in", researching: false });
    expect(inCellar(id)).toBe("paused");
  });
});
