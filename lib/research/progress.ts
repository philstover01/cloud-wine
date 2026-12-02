import { type Db, type ResearchPauseReason, countResearchJobs, getResearchPause } from "@/lib/db";

/** How far research has got with the wines queued in this round. The body of `GET /api/research`. */
export type ResearchProgress = {
  /** Wines queued in this round. */
  total: number;
  /** Of those, how many are finished. */
  researched: number;
  /** Of those, how many could not be researched after several tries. */
  failed: number;
  /** Of those, how many are still to do. */
  waiting: number;
  /** Set while the queue is paused: why, and when it tries again by itself. */
  paused: { reason: ResearchPauseReason; until: string | null } | null;
};

export function researchProgress(db: Db): ResearchProgress {
  const counts = countResearchJobs(db);
  const pause = getResearchPause(db);
  return {
    total: counts.total,
    researched: counts.done,
    failed: counts.failed,
    waiting: counts.outstanding,
    // A pause only matters while something is waiting on it.
    paused: pause && counts.outstanding > 0 ? { reason: pause.reason, until: pause.until } : null,
  };
}
