// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiConfigurationError, AiRateLimitError, type AiProvider, type ResearchResult, type WineDetails } from "@/lib/ai";
import { createStubProvider, STUB_FIXTURES } from "@/lib/ai/stub";
import {
  type Db,
  addResearch,
  countResearchJobs,
  createWine,
  enqueueResearchJobs,
  getResearchPause,
  listResearch,
  listResearchJobs,
  openDatabase,
  pauseResearch,
  startResearchJob,
} from "@/lib/db";
import { researchProgress } from "@/lib/research/progress";
import {
  isResearchQueued,
  queueResearch,
  resumeResearchQueue,
  startResearchQueue,
  stopResearchQueue,
  whenResearchIdle,
} from "@/lib/research/queue";
import { MAX_ATTEMPTS, PAUSE_MS, RETRY_DELAY_MS, classifyFailure, researchPaceMs } from "@/lib/research/settings";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

// Every wine and research answer here is invented for these tests.

const START = new Date("2026-12-01T20:00:00.000Z");
const previousPace = process.env.RESEARCH_PACE_SECONDS;

let temp: TempDatabase;
beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.RESEARCH_PACE_SECONDS = "0";
  temp = openTempDatabase();
});
afterEach(async () => {
  await whenResearchIdle();
  stopResearchQueue();
  temp.cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  process.env.RESEARCH_PACE_SECONDS = previousPace;
});

/** Moves the clock on, then lets the queue do whatever it now can. */
async function after(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await whenResearchIdle();
}
const seconds = (n: number) => n * 1000;
const minutes = (n: number) => n * 60_000;

const stub = createStubProvider();
const result = (changes: Partial<ResearchResult> = {}): ResearchResult => ({
  readyFrom: 2027,
  peak: 2030,
  drinkBy: 2034,
  rung: 3,
  confidence: "medium",
  reason: "Made up for a test.",
  sources: [],
  origin: null,
  ...changes,
});

/** A provider whose research answers (or failures) are whatever the test says, call by call. */
function providerAnswering(answer: (wine: WineDetails, call: number) => Promise<ResearchResult>) {
  const asked: string[] = [];
  const provider: AiProvider = {
    ...stub,
    researchWine: async (wine) => {
      asked.push(wine.name);
      return answer(wine, asked.length);
    },
  };
  return { provider, asked };
}

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });

let made = 0;
function wines(count: number, db: Db = temp.db) {
  return Array.from({ length: count }, () => {
    made += 1;
    return createWine(db, { producer: "Larkspur Hill", name: `Cuvée ${made}`, vintage: 2021 });
  });
}
const researched = (wine: { id: number }) => listResearch(temp.db, wine.id).length;
const job = (wine: { id: number }) => listResearchJobs(temp.db).find((one) => one.wineId === wine.id);

describe("pacing", () => {
  it("waits the configured time between one wine and the next", async () => {
    process.env.RESEARCH_PACE_SECONDS = "5";
    const [a, b, c] = wines(3);
    const { provider, asked } = providerAnswering(async () => result());

    queueResearch(temp.db, [a.id, b.id, c.id], { provider });
    await after(0);
    expect(asked).toHaveLength(1);
    expect(researchProgress(temp.db)).toMatchObject({ total: 3, researched: 1, waiting: 2, paused: null });

    await after(seconds(5) - 1);
    expect(asked).toHaveLength(1);
    await after(1);
    expect(asked).toHaveLength(2);

    await after(seconds(5));
    expect(asked).toEqual([a.name, b.name, c.name]);
    expect(researchProgress(temp.db)).toMatchObject({ total: 3, researched: 3, waiting: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reads the pace from RESEARCH_PACE_SECONDS, falling back to two seconds", () => {
    expect(researchPaceMs({})).toBe(2000);
    expect(researchPaceMs({ RESEARCH_PACE_SECONDS: "0" })).toBe(0);
    expect(researchPaceMs({ RESEARCH_PACE_SECONDS: "0.5" })).toBe(500);
    expect(researchPaceMs({ RESEARCH_PACE_SECONDS: " 30 " })).toBe(30_000);
    expect(researchPaceMs({ RESEARCH_PACE_SECONDS: "soon" })).toBe(2000);
    expect(researchPaceMs({ RESEARCH_PACE_SECONDS: "-1" })).toBe(2000);
    expect(researchPaceMs({ RESEARCH_PACE_SECONDS: "999999" })).toBe(3_600_000);
  });
});

describe("pacing between wines queued one after another", () => {
  it("leaves the same gap when the next wine is queued just after the last one finished", async () => {
    process.env.RESEARCH_PACE_SECONDS = "5";
    const [a, b] = wines(2);
    const { provider, asked } = providerAnswering(async () => result());

    queueResearch(temp.db, [a.id], { provider });
    await after(seconds(1));
    queueResearch(temp.db, [b.id], { provider });
    await after(seconds(4) - 1);
    expect(asked).toEqual([a.name]);
    expect(isResearchQueued(temp.db, b.id)).toBe(true);

    await after(1);
    expect(asked).toEqual([a.name, b.name]);
  });
});

describe("pausing on a rate limit", () => {
  it("stops the whole queue for as long as the provider asked, then carries on by itself", async () => {
    const [a, b] = wines(2);
    const { provider, asked } = providerAnswering(async (_wine, call) => {
      if (call === 1) throw new AiRateLimitError("Slow down.", 120);
      return result();
    });

    queueResearch(temp.db, [a.id, b.id], { provider });
    await after(0);

    // The wine goes back in line, the try is not held against it, and nothing else is asked.
    expect(asked).toEqual([a.name]);
    expect(researched(a) + researched(b)).toBe(0);
    expect(job(a)).toMatchObject({ status: "waiting", attempts: 0, lastError: "Slow down." });
    expect(getResearchPause(temp.db)).toEqual({ reason: "rate_limit", until: new Date(START.getTime() + seconds(120)).toISOString() });
    expect(researchProgress(temp.db)).toMatchObject({ total: 2, researched: 0, waiting: 2, paused: { reason: "rate_limit" } });

    await after(seconds(120) - 1);
    expect(asked).toHaveLength(1);

    await after(1);
    expect(asked).toEqual([a.name, a.name, b.name]);
    expect(researched(a)).toBe(1);
    expect(researched(b)).toBe(1);
    expect(getResearchPause(temp.db)).toBeUndefined();
    expect(researchProgress(temp.db)).toMatchObject({ researched: 2, waiting: 0, paused: null });
  });

  it("waits a minute when the provider does not say how long", async () => {
    const [a] = wines(1);
    const { provider, asked } = providerAnswering(async (_wine, call) => {
      if (call === 1) throw new AiRateLimitError("Slow down.");
      return result();
    });

    queueResearch(temp.db, [a.id], { provider });
    await after(PAUSE_MS.rate_limit - 1);
    expect(asked).toHaveLength(1);
    await after(1);
    expect(researched(a)).toBe(1);
  });

  it("pauses again if the limit still holds", async () => {
    const [a] = wines(1);
    const { provider, asked } = providerAnswering(async (_wine, call) => {
      if (call <= 2) throw new AiRateLimitError("Slow down.", 10);
      return result();
    });

    queueResearch(temp.db, [a.id], { provider });
    await after(seconds(10));
    expect(asked).toHaveLength(2);
    expect(getResearchPause(temp.db)?.reason).toBe("rate_limit");

    await after(seconds(10));
    expect(researched(a)).toBe(1);
    expect(job(a)).toMatchObject({ status: "done", attempts: 1 });
  });
});

describe("pausing when the sign-in has lapsed", () => {
  const lapsed = () => named("AiSignInRequiredError", "Sign in again on the host.");

  it("stops, and carries on at once when resumed", async () => {
    const [a, b] = wines(2);
    let signedIn = false;
    const { provider, asked } = providerAnswering(async () => {
      if (!signedIn) throw lapsed();
      return result();
    });

    queueResearch(temp.db, [a.id, b.id], { provider });
    await after(0);
    expect(asked).toHaveLength(1);
    expect(researchProgress(temp.db).paused).toMatchObject({ reason: "sign_in" });
    expect(isResearchQueued(temp.db, a.id)).toBe(true);

    // Resumed too early: one try, then paused again.
    resumeResearchQueue(temp.db);
    await after(0);
    expect(asked).toHaveLength(2);
    expect(researchProgress(temp.db).paused).toMatchObject({ reason: "sign_in" });

    signedIn = true;
    resumeResearchQueue(temp.db);
    await after(0);
    expect(researched(a)).toBe(1);
    expect(researched(b)).toBe(1);
    expect(researchProgress(temp.db)).toMatchObject({ researched: 2, waiting: 0, paused: null });
  });

  it("looks again by itself every quarter of an hour", async () => {
    const [a] = wines(1);
    let signedIn = false;
    const { provider, asked } = providerAnswering(async () => {
      if (!signedIn) throw lapsed();
      return result();
    });

    queueResearch(temp.db, [a.id], { provider });
    await after(minutes(15) - 1);
    expect(asked).toHaveLength(1);
    await after(1);
    expect(asked).toHaveLength(2);

    signedIn = true;
    await after(minutes(15));
    expect(researched(a)).toBe(1);
  });

  it("asking for a wine to be researched again lifts the pause", async () => {
    const [a] = wines(1);
    let signedIn = false;
    const { provider } = providerAnswering(async () => {
      if (!signedIn) throw lapsed();
      return result();
    });
    queueResearch(temp.db, [a.id], { provider });
    await after(0);

    signedIn = true;
    queueResearch(temp.db, [a.id], { again: true });
    await after(0);

    expect(researched(a)).toBe(1);
    expect(getResearchPause(temp.db)).toBeUndefined();
  });

  it("a provider that is not set up, or a spent plan, pauses the same way", async () => {
    const [a] = wines(1);
    const { provider } = providerAnswering(async () => {
      throw new AiConfigurationError("OPENAI_API_KEY is not set.");
    });
    queueResearch(temp.db, [a.id], { provider });
    await after(0);
    expect(researchProgress(temp.db).paused).toMatchObject({ reason: "setup" });

    expect(classifyFailure(named("AiUsageLimitError", "The plan is spent."))).toEqual({
      kind: "pause",
      reason: "usage_limit",
      ms: PAUSE_MS.usage_limit,
    });
  });
});

describe("retrying a wine whose research failed", () => {
  it("tries again later, waiting longer each time, without holding up other wines", async () => {
    const [flaky, fine] = wines(2);
    let tries = 0;
    const { provider, asked } = providerAnswering(async (wine) => {
      if (wine.name === flaky.name && ++tries < 3) throw new Error("Nothing came back.");
      return result();
    });

    queueResearch(temp.db, [flaky.id, fine.id], { provider });
    await after(0);
    expect(asked).toEqual([flaky.name, fine.name]);
    expect(researched(fine)).toBe(1);
    expect(job(flaky)).toMatchObject({ status: "waiting", attempts: 1, lastError: "Nothing came back." });
    expect(getResearchPause(temp.db)).toBeUndefined();

    await after(RETRY_DELAY_MS - 1);
    expect(tries).toBe(1);
    await after(1);
    expect(tries).toBe(2);

    await after(RETRY_DELAY_MS * 2 - 1);
    expect(tries).toBe(2);
    await after(1);
    expect(tries).toBe(3);
    expect(researched(flaky)).toBe(1);
    expect(job(flaky)).toMatchObject({ status: "done", attempts: 3 });
  });

  it("gives up after three tries and says so in the progress", async () => {
    const [bad, fine] = wines(2);
    const { provider, asked } = providerAnswering(async (wine) => {
      if (wine.name === bad.name) throw new Error("Nothing came back.");
      return result();
    });

    queueResearch(temp.db, [bad.id, fine.id], { provider });
    await after(RETRY_DELAY_MS * 4);

    expect(asked.filter((name) => name === bad.name)).toHaveLength(MAX_ATTEMPTS);
    expect(job(bad)).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
    expect(isResearchQueued(temp.db, bad.id)).toBe(false);
    expect(researchProgress(temp.db)).toEqual({ total: 2, researched: 1, failed: 1, waiting: 0, paused: null });
    expect(vi.getTimerCount()).toBe(0);

    // It can still be asked for again.
    provider.researchWine = async () => result({ reason: "Found on a later look." });
    queueResearch(temp.db, [bad.id], { provider, again: true });
    await after(0);
    expect(listResearch(temp.db, bad.id)[0].reason).toBe("Found on a later look.");
  });

  it("does not retry what trying again cannot fix", async () => {
    const [a] = wines(1);
    const { provider, asked } = providerAnswering(async () => {
      throw named("AiNotPermittedError", "This account may not do that.");
    });

    queueResearch(temp.db, [a.id], { provider });
    await after(minutes(10));

    expect(asked).toHaveLength(1);
    expect(job(a)).toMatchObject({ status: "failed", attempts: 1 });
  });
});

describe("the queue is kept in the database", () => {
  it("carries on after a restart, including a wine that was being researched when the server stopped", async () => {
    const labels = ["marvao-douro-2020", "tidewater-pinot-2021", "alamos-altos-malbec-2021"].map(
      (id) => STUB_FIXTURES.find((fixture) => fixture.id === id)!.label,
    );
    const [a, b, c] = labels.map((label) => createWine(temp.db, label));
    enqueueResearchJobs(temp.db, [a.id, b.id, c.id], { createdBy: "member-1" });
    startResearchJob(temp.db, listResearchJobs(temp.db)[0].id); // caught mid-research
    expect(countResearchJobs(temp.db)).toMatchObject({ total: 3, outstanding: 3 });

    // The server stops and starts again: a new connection to the same file.
    const reopened = openDatabase({ dataDir: temp.dataDir });
    try {
      startResearchQueue(reopened.db);
      await after(0);

      for (const wine of [a, b, c]) {
        expect(listResearch(reopened.db, wine.id)).toMatchObject([{ createdBy: "member-1" }]);
      }
      expect(researchProgress(reopened.db)).toEqual({ total: 3, researched: 3, failed: 0, waiting: 0, paused: null });
    } finally {
      await whenResearchIdle();
      stopResearchQueue();
      reopened.close();
    }
  });

  it("a pause holds across a restart", async () => {
    const [a] = wines(1);
    enqueueResearchJobs(temp.db, [a.id]);
    pauseResearch(temp.db, "rate_limit", new Date(START.getTime() + minutes(5)));

    startResearchQueue(temp.db);
    await after(minutes(5) - 1);
    expect(researched(a)).toBe(0);

    await after(1);
    expect(researched(a)).toBe(1);
  });

  it("skips a wine that already has research, and counts it as done", async () => {
    const [a] = wines(1);
    addResearch(temp.db, { wineId: a.id, rung: 4, confidence: "low", reason: "Already looked into." });
    const { provider, asked } = providerAnswering(async () => result());

    queueResearch(temp.db, [a.id], { provider });
    await after(0);

    expect(asked).toHaveLength(0);
    expect(researchProgress(temp.db)).toMatchObject({ total: 1, researched: 1, waiting: 0 });
  });

  it("counts a round: wines queued while it runs join it, and the next round starts from nothing", async () => {
    process.env.RESEARCH_PACE_SECONDS = "5";
    const [a, b, c, d] = wines(4);
    const { provider } = providerAnswering(async () => result());

    queueResearch(temp.db, [a.id, b.id], { provider });
    await after(0);
    queueResearch(temp.db, [c.id, b.id], { provider });
    expect(researchProgress(temp.db)).toMatchObject({ total: 3, researched: 1, waiting: 2 });

    await after(seconds(10));
    expect(researchProgress(temp.db)).toMatchObject({ total: 3, researched: 3, waiting: 0 });

    queueResearch(temp.db, [d.id], { provider });
    expect(researchProgress(temp.db)).toMatchObject({ total: 1, researched: 0, waiting: 1 });
    await after(seconds(5));
    expect(researchProgress(temp.db)).toMatchObject({ total: 1, researched: 1, waiting: 0 });
  });

  it("removing a wine takes it out of the queue", async () => {
    const [a] = wines(1);
    enqueueResearchJobs(temp.db, [a.id, 987654]);
    expect(countResearchJobs(temp.db).total).toBe(1);
  });
});
