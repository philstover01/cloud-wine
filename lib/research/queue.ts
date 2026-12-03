import { type AiMember, type AiProvider, getAiProvider } from "@/lib/ai";
import {
  type Clock,
  type Db,
  type ResearchJob,
  enqueueResearchJobs,
  finishResearchJob,
  getLatestResearch,
  getMember,
  getResearchPause,
  isResearchJobOutstanding,
  listWineIdsInCellar,
  nextResearchJob,
  nextResearchJobTime,
  pauseResearch,
  recoverResearchJobs,
  requeueResearchJob,
  resumeResearch,
  startResearchJob,
} from "@/lib/db";
import { researchAndStore } from "./pipeline";
import { MAX_ATTEMPTS, RETRY_DELAY_MS, classifyFailure, researchPaceMs } from "./settings";

/**
 * Research runs in the background, one wine at a time, after the save that
 * asked for it has answered.
 *
 * The line of waiting wines is kept in the database (`research_jobs`), so it
 * survives a restart: `startResearchQueue` picks it up when the server starts.
 * This file is the worker that walks the line:
 *
 * - pacing: it leaves `RESEARCH_PACE_SECONDS` between one wine and the next;
 * - pause: when the provider says to slow down, the plan's limit is spent,
 *   the sign-in has lapsed or the provider is not set up, the whole queue
 *   stops, the wine goes back in line, and the queue tries again by itself
 *   later (or at once, when someone asks: `resumeResearchQueue`);
 * - retry: any other failure sends just that wine to the back to be tried
 *   again later, a few times, before it is given up on.
 *
 * Queue timing reads the real clock (`Date`), which tests replace with fake timers.
 */
type Runner = {
  db: Db;
  /** Set by tests; otherwise the provider chosen by `AI_PROVIDER`, looked up for each wine. */
  provider?: AiProvider;
  /** Set by tests: the clock research rows are stamped with. */
  stamp?: Clock;
  /** Set while the queue is waiting for a time to come. */
  timer: ReturnType<typeof setTimeout> | null;
  /** Set while the queue is working. */
  loop: Promise<void> | null;
  /** When the last wine's research ended, for pacing. Not kept across a restart. */
  lastRunAt: number | null;
};

// On globalThis so the dev server's module reloads share the workers, like the database.
const globalForQueue = globalThis as typeof globalThis & { __cloudWineResearchRunners?: Map<Db, Runner> };
const runners = (): Map<Db, Runner> => (globalForQueue.__cloudWineResearchRunners ??= new Map());

function runnerFor(db: Db): Runner {
  let runner = runners().get(db);
  if (!runner) {
    runner = { db, timer: null, loop: null, lastRunAt: null };
    runners().set(db, runner);
  }
  return runner;
}

export type QueueOptions = {
  /** Who saved the wine; recorded as `research.created_by`. */
  createdBy?: string | null;
  /** Research the wine even when it already has research: a new result is added and the old ones are kept. */
  again?: boolean;
  /** For tests: the provider this process uses for this database from now on. */
  provider?: AiProvider;
  /** For tests: the clock research rows are stamped with. */
  clock?: Clock;
};

/**
 * Queues research for these wines and returns at once, with how many were put
 * in line. A wine already waiting is not queued twice, and a wine that has
 * research by the time its turn comes is skipped unless `again` is set. Never
 * throws: a failure is logged for whoever runs the server.
 *
 * Asking for a wine to be researched `again` is someone asking now, so it also
 * lifts a pause: the queue tries straight away rather than at its next check.
 */
export function queueResearch(db: Db, wineIds: Iterable<number>, options: QueueOptions = {}): number {
  try {
    const queued = enqueueResearchJobs(db, wineIds, { again: options.again, createdBy: options.createdBy });
    const runner = runnerFor(db);
    if (options.provider) runner.provider = options.provider;
    if (options.clock) runner.stamp = options.clock;
    if (options.again && getResearchPause(db)) resumeResearch(db);
    wake(runner);
    return queued;
  } catch (error) {
    console.error("Research could not be queued:", messageOf(error));
    return 0;
  }
}

/**
 * Researches every wine with a bottle in the cellar again. Returns how many
 * wines were put in line; one already waiting is not counted twice.
 */
export function queueResearchForCellar(db: Db, options: Omit<QueueOptions, "again"> = {}): number {
  return queueResearch(db, listWineIdsInCellar(db), { ...options, again: true });
}

/** A save, as the functions in `lib/cellar/` report it. */
type Saved = { wine: { id: number }; matched: boolean; alreadySaved?: boolean };

/** Queues research for each wine these saves put on the list for the first time. */
export function queueResearchForNewWines(db: Db, saved: Saved | readonly Saved[], options: QueueOptions = {}): void {
  const all: readonly Saved[] = Array.isArray(saved) ? saved : [saved as Saved];
  queueResearch(
    db,
    all.filter((one) => !one.matched && !one.alreadySaved).map((one) => one.wine.id),
    options,
  );
}

/** True while research for this wine is waiting or running. */
export function isResearchQueued(db: Db, wineId: number): boolean {
  return isResearchJobOutstanding(db, wineId);
}

/**
 * Picks the queue up when the server starts: wines that were being researched
 * when it stopped go back in line, and the line carries on.
 */
export function startResearchQueue(db: Db): void {
  const runner = runnerFor(db);
  if (!runner.loop) recoverResearchJobs(db);
  wake(runner);
}

/** Lifts a pause and carries on at once. */
export function resumeResearchQueue(db: Db): void {
  resumeResearch(db);
  wake(runnerFor(db));
}

/**
 * Resolves once the queue has nothing it can do without waiting: the line is
 * empty, or what is left is waiting for a time to come (pacing, a retry, a
 * pause). For tests and clean shutdown.
 */
export async function whenResearchIdle(): Promise<void> {
  for (;;) {
    const working = [...runners().values()].flatMap((runner) => (runner.loop ? [runner.loop] : []));
    if (working.length === 0) return;
    await Promise.all(working);
  }
}

/**
 * Stops every timer, so nothing wakes later. Waiting wines stay in the
 * database; `startResearchQueue` or the next thing queued carries on. For tests
 * and clean shutdown.
 */
export function stopResearchQueue(): void {
  for (const runner of runners().values()) {
    if (runner.timer) clearTimeout(runner.timer);
    runner.timer = null;
  }
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Starts the worker unless it is already working. */
function wake(runner: Runner): void {
  if (runner.loop) return;
  if (runner.timer) clearTimeout(runner.timer);
  runner.timer = null;
  runner.loop = work(runner);
}

// setTimeout cannot wait longer than this; the worker just looks again when it fires.
const LONGEST_TIMER_MS = 2 ** 31 - 1;

function wakeAt(runner: Runner, time: number): void {
  const delay = Math.min(Math.max(0, time - Date.now()), LONGEST_TIMER_MS);
  const timer = setTimeout(() => {
    runner.timer = null;
    wake(runner);
  }, delay);
  // A waiting queue must not keep the process alive.
  if (typeof timer === "object" && typeof timer.unref === "function") timer.unref();
  runner.timer = timer;
}

async function work(runner: Runner): Promise<void> {
  try {
    // Let whoever queued the research answer first.
    await Promise.resolve();
    for (;;) {
      const next = await step(runner);
      if (next === "again") continue;
      if (next !== "idle") wakeAt(runner, next);
      return;
    }
  } catch (error) {
    // The database was closed under the queue (shutdown, or a test tidying up): stop quietly.
    if (/not open/i.test(messageOf(error))) runners().delete(runner.db);
    else console.error("The research queue stopped:", messageOf(error));
  } finally {
    runner.loop = null;
  }
}

/** Does one thing. Returns "again" to carry on at once, a time to wake at, or "idle" when the line is empty. */
async function step(runner: Runner): Promise<"again" | "idle" | number> {
  const { db } = runner;
  const now = new Date();

  const pause = getResearchPause(db);
  if (pause) {
    // With no time set, the queue waits to be resumed.
    if (pause.until === null) return "idle";
    const until = new Date(pause.until).getTime();
    if (until > now.getTime()) return until;
    resumeResearch(db);
  }

  const waiting = nextResearchJob(db, now);
  if (!waiting) {
    const at = nextResearchJobTime(db);
    return at ? new Date(at).getTime() : "idle";
  }
  // Pacing: leave a gap after the last wine, whenever the next one was queued.
  const pace = researchPaceMs();
  if (pace > 0 && runner.lastRunAt !== null && now.getTime() < runner.lastRunAt + pace) return runner.lastRunAt + pace;

  const job = startResearchJob(db, waiting.id);
  if (!job) return "again";

  try {
    if (job.again || !getLatestResearch(db, job.wineId)) {
      // Research runs as the member who queued it: with Sign in with ChatGPT, on their plan and nobody else's.
      const provider = runner.provider ?? getAiProvider(process.env, memberWhoQueued(db, job));
      try {
        await researchAndStore(db, job.wineId, { provider, createdBy: job.createdBy, clock: runner.stamp });
      } finally {
        runner.lastRunAt = Date.now();
      }
    }
    finishResearchJob(db, job.id, "done");
  } catch (error) {
    failed(db, job, error);
  }
  // The next step works out what comes next: a pause, the pacing gap, or the next wine.
  return "again";
}

/**
 * The household member a job was queued by (`created_by` holds their member
 * id), or undefined when it does not say or they are no longer a member.
 * Without a member, Sign in with ChatGPT refuses the request and the queue
 * pauses; it never borrows another member's plan.
 */
function memberWhoQueued(db: Db, job: ResearchJob): AiMember | undefined {
  if (!/^[1-9]\d*$/.test(job.createdBy ?? "")) return undefined;
  const member = getMember(db, Number(job.createdBy));
  return member ? { name: member.name, accountId: member.accountId } : undefined;
}

/** Records a failure: pauses the whole queue, or sends the wine back to be tried later, or gives up on it. */
function failed(db: Db, job: ResearchJob, error: unknown): void {
  const message = messageOf(error).slice(0, 300);
  console.error(`Research failed for wine ${job.wineId}:`, message);

  const failure = classifyFailure(error);
  if (failure.kind === "pause") {
    requeueResearchJob(db, job.id, { notBefore: null, error: message, giveBackAttempt: true });
    pauseResearch(db, failure.reason, new Date(Date.now() + failure.ms));
    return;
  }
  if (failure.kind === "give_up" || job.attempts >= MAX_ATTEMPTS) {
    finishResearchJob(db, job.id, "failed", message);
  } else {
    const wait = RETRY_DELAY_MS * 2 ** (job.attempts - 1);
    requeueResearchJob(db, job.id, { notBefore: new Date(Date.now() + wait), error: message });
  }
}
