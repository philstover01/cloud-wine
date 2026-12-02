import { type AiProvider, getAiProvider } from "@/lib/ai";
import { type Clock, type Db, getLatestResearch, listWineIdsInCellar } from "@/lib/db";
import { researchAndStore } from "./pipeline";

/**
 * Research runs in the background, one wine at a time, after the save that
 * asked for it has answered. The line of waiting wines lives in this process
 * only: a wine whose research fails, or that is waiting when the server stops,
 * stays unresearched until research is run again (`again`, below). (The queue that survives a
 * restart, paces itself and retries is CW-22.)
 */
type QueueState = { waiting: Set<number>; tail: Promise<void> };

// On globalThis so the dev server's module reloads share one queue, like the database.
const globalForQueue = globalThis as typeof globalThis & { __cloudWineResearchQueue?: QueueState };
const state = (): QueueState => (globalForQueue.__cloudWineResearchQueue ??= { waiting: new Set(), tail: Promise.resolve() });

export type QueueOptions = {
  /** Who saved the wine; recorded as `research.created_by`. */
  createdBy?: string | null;
  /** Defaults to the provider chosen by `AI_PROVIDER`, looked up when the wine's turn comes. */
  provider?: AiProvider;
  clock?: Clock;
  /** Research the wine even when it already has research: a new result is added and the old ones are kept. */
  again?: boolean;
};

/**
 * Queues research for these wines and returns at once. A wine already waiting
 * is not queued twice, and a wine that has research by the time its turn comes
 * is skipped unless `again` is set. Never throws and never rejects: a failure is logged for whoever
 * runs the server and the next wine carries on.
 */
export function queueResearch(db: Db, wineIds: Iterable<number>, options: QueueOptions = {}): number {
  const queue = state();
  let queued = 0;
  for (const wineId of new Set(wineIds)) {
    if (queue.waiting.has(wineId)) continue;
    queue.waiting.add(wineId);
    queued += 1;
    queue.tail = queue.tail.then(async () => {
      try {
        if (!options.again && getLatestResearch(db, wineId)) return;
        const provider = options.provider ?? getAiProvider();
        await researchAndStore(db, wineId, { provider, createdBy: options.createdBy, clock: options.clock });
      } catch (error) {
        console.error(`Research failed for wine ${wineId}:`, error instanceof Error ? error.message : error);
      } finally {
        queue.waiting.delete(wineId);
      }
    });
  }
  return queued;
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
export function isResearchQueued(wineId: number): boolean {
  return state().waiting.has(wineId);
}

/** Resolves once everything queued so far has been researched. For tests and clean shutdown. */
export async function whenResearchIdle(): Promise<void> {
  const queue = state();
  let tail: Promise<void>;
  do {
    tail = queue.tail;
    await tail;
  } while (tail !== queue.tail);
}
