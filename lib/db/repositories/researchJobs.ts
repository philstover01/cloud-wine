import { and, asc, desc, eq, inArray, isNull, lte, min, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type ResearchJob, type ResearchPauseReason, researchJobs, researchQueueState, wines } from "../schema";

/*
 * The research queue, as rows. A job is one wine waiting to be researched:
 *
 *   waiting → running → done
 *                     → waiting again (after a failure, not before `not_before`)
 *                     → failed (after too many tries)
 *
 * A "round" is everything queued since the queue was last empty. Finished jobs
 * of the round are kept so progress can be counted, and are cleared when the
 * next round starts. What research found is in the `research` table, not here.
 */

const OUTSTANDING = ["waiting", "running"] as const;
const outstanding = () => inArray(researchJobs.status, [...OUTSTANDING]);

export type ResearchJobRequest = {
  /** Research the wine even if it already has research. */
  again?: boolean;
  /** Who asked; recorded as `research.created_by`. */
  createdBy?: string | null;
};

/**
 * Puts these wines in the queue and returns how many were added. A wine already
 * waiting is not added twice (though with `again` a waiting job is upgraded and
 * loses any wait before its next try), and a wine that is not on the list is
 * left out.
 */
export function enqueueResearchJobs(
  db: Db,
  wineIds: Iterable<number>,
  request: ResearchJobRequest = {},
  clock: Clock = systemClock,
): number {
  const ids = [...new Set(wineIds)];
  if (ids.length === 0) return 0;

  return db.transaction((tx) => {
    const known = new Set(
      tx
        .select({ id: wines.id })
        .from(wines)
        .where(inArray(wines.id, ids))
        .all()
        .map((row) => row.id),
    );
    const inQueue = new Map(
      tx
        .select()
        .from(researchJobs)
        .where(outstanding())
        .all()
        .map((job) => [job.wineId, job]),
    );
    const now = timestamp(clock);
    const fresh = ids.filter((id) => known.has(id) && !inQueue.has(id));

    if (request.again) {
      // Someone is asking now: a job already in line is tried at the next turn, not after its wait.
      const asked = ids.flatMap((id) => {
        const job = inQueue.get(id);
        return job && job.status === "waiting" && (!job.again || job.notBefore !== null) ? [job.id] : [];
      });
      if (asked.length > 0) {
        tx.update(researchJobs).set({ again: true, notBefore: null, updatedAt: now }).where(inArray(researchJobs.id, asked)).run();
      }
    }
    if (fresh.length === 0) return 0;

    // Nothing waiting: this starts a new round, so the last round's finished jobs go.
    if (inQueue.size === 0) tx.delete(researchJobs).run();
    tx.insert(researchJobs)
      .values(
        fresh.map((wineId) => ({
          wineId,
          again: request.again ?? false,
          createdBy: request.createdBy ?? null,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run();
    return fresh.length;
  });
}

/** The job to run next: the oldest waiting one whose time has come. */
export function nextResearchJob(db: Db, now: Date): ResearchJob | undefined {
  return db
    .select()
    .from(researchJobs)
    .where(
      and(
        eq(researchJobs.status, "waiting"),
        or(isNull(researchJobs.notBefore), lte(researchJobs.notBefore, now.toISOString())),
      ),
    )
    .orderBy(asc(researchJobs.id))
    .limit(1)
    .get();
}

/**
 * When the next waiting job may run: the earliest `not_before` among waiting
 * jobs. Null when nothing is waiting (or a job could run right away).
 */
export function nextResearchJobTime(db: Db): string | null {
  const row = db
    .select({ at: min(researchJobs.notBefore) })
    .from(researchJobs)
    .where(eq(researchJobs.status, "waiting"))
    .get();
  return row?.at ?? null;
}

/** Marks a job as running and counts the attempt. */
export function startResearchJob(db: Db, id: number, clock: Clock = systemClock): ResearchJob | undefined {
  return db
    .update(researchJobs)
    .set({ status: "running", attempts: sql`${researchJobs.attempts} + 1`, updatedAt: timestamp(clock) })
    .where(eq(researchJobs.id, id))
    .returning()
    .get();
}

/** Closes a job: researched (or nothing to do), or given up on. */
export function finishResearchJob(
  db: Db,
  id: number,
  status: "done" | "failed",
  error: string | null = null,
  clock: Clock = systemClock,
): void {
  db.update(researchJobs)
    .set({ status, notBefore: null, lastError: error, updatedAt: timestamp(clock) })
    .where(eq(researchJobs.id, id))
    .run();
}

export type ResearchJobRetry = {
  /** Earliest time for the next try; null for any time. */
  notBefore: Date | null;
  error: string | null;
  /** True when the try should not count (the queue paused; the wine was not the problem). */
  giveBackAttempt?: boolean;
};

/** Puts a running job back in line. */
export function requeueResearchJob(db: Db, id: number, retry: ResearchJobRetry, clock: Clock = systemClock): void {
  db.update(researchJobs)
    .set({
      status: "waiting",
      notBefore: retry.notBefore ? retry.notBefore.toISOString() : null,
      lastError: retry.error,
      attempts: retry.giveBackAttempt ? sql`max(${researchJobs.attempts} - 1, 0)` : sql`${researchJobs.attempts}`,
      updatedAt: timestamp(clock),
    })
    .where(eq(researchJobs.id, id))
    .run();
}

/**
 * Puts jobs that were running when the server stopped back in line. Call once
 * at start, before anything runs. Returns how many there were.
 */
export function recoverResearchJobs(db: Db, clock: Clock = systemClock): number {
  return db
    .update(researchJobs)
    .set({ status: "waiting", notBefore: null, updatedAt: timestamp(clock) })
    .where(eq(researchJobs.status, "running"))
    .returning({ id: researchJobs.id })
    .all().length;
}

/** True while research for this wine is waiting or running. */
export function isResearchJobOutstanding(db: Db, wineId: number): boolean {
  return Boolean(
    db
      .select({ id: researchJobs.id })
      .from(researchJobs)
      .where(and(eq(researchJobs.wineId, wineId), outstanding()))
      .limit(1)
      .get(),
  );
}

/** The wine's newest job in the current round, or undefined when it has none. */
export function getLatestResearchJob(db: Db, wineId: number): ResearchJob | undefined {
  return db.select().from(researchJobs).where(eq(researchJobs.wineId, wineId)).orderBy(desc(researchJobs.id)).limit(1).get();
}

export type ResearchJobCounts = {
  /** Wines in the current round. */
  total: number;
  /** Finished: researched, or found to need nothing. */
  done: number;
  /** Given up on after repeated failures. */
  failed: number;
  /** Still waiting or running. */
  outstanding: number;
};

/** How far the current round has got. */
export function countResearchJobs(db: Db): ResearchJobCounts {
  const rows = db
    .select({ status: researchJobs.status, n: sql<number>`count(*)` })
    .from(researchJobs)
    .groupBy(researchJobs.status)
    .all();
  const of = (status: ResearchJob["status"]) => rows.find((row) => row.status === status)?.n ?? 0;
  const counts = { done: of("done"), failed: of("failed"), outstanding: of("waiting") + of("running") };
  return { total: counts.done + counts.failed + counts.outstanding, ...counts };
}

/** Every job of the current round, oldest first. */
export function listResearchJobs(db: Db): ResearchJob[] {
  return db.select().from(researchJobs).orderBy(asc(researchJobs.id)).all();
}

export type ResearchPause = {
  reason: ResearchPauseReason;
  /** When the queue tries again by itself (ISO 8601); null means only when resumed. */
  until: string | null;
};

/** Why the queue is paused, or undefined when it is not. */
export function getResearchPause(db: Db): ResearchPause | undefined {
  const row = db.select().from(researchQueueState).where(eq(researchQueueState.id, 1)).get();
  return row?.pausedReason ? { reason: row.pausedReason, until: row.pausedUntil } : undefined;
}

/** Pauses the queue. The pause is stored, so it holds across a restart. */
export function pauseResearch(db: Db, reason: ResearchPauseReason, until: Date | null, clock: Clock = systemClock): void {
  const values = { pausedReason: reason, pausedUntil: until ? until.toISOString() : null, updatedAt: timestamp(clock) };
  db.insert(researchQueueState)
    .values({ id: 1, ...values })
    .onConflictDoUpdate({ target: researchQueueState.id, set: values })
    .run();
}

/** Lifts a pause, if there is one. */
export function resumeResearch(db: Db, clock: Clock = systemClock): void {
  db.update(researchQueueState)
    .set({ pausedReason: null, pausedUntil: null, updatedAt: timestamp(clock) })
    .where(eq(researchQueueState.id, 1))
    .run();
}
