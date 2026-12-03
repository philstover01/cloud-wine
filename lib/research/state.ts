/**
 * Where a wine's research stands, in one word. No database in this file, so
 * client components can import it.
 *
 * - `none`: never researched, and nothing is waiting;
 * - `queued`: waiting its turn (or waiting to be tried again after a failure);
 * - `running`: being researched right now;
 * - `paused`: waiting, but the whole queue has stopped for now (`ResearchReport.paused` says why);
 * - `done`: there is research to show;
 * - `failed`: the last try was given up on. Older research, if any, is still shown.
 */
export const RESEARCH_STATES = ["none", "queued", "running", "paused", "done", "failed"] as const;
export type ResearchState = (typeof RESEARCH_STATES)[number];

/** The status of a wine's newest job in the queue's current round, if it has one. */
type JobStatus = "waiting" | "running" | "done" | "failed";

/** True while a result may still arrive without anyone asking again. */
export const isUnderWay = (state: ResearchState): boolean => state === "queued" || state === "running" || state === "paused";

export function researchStateOf(job: JobStatus | undefined, hasResearch: boolean, queuePaused: boolean): ResearchState {
  if (job === "running") return "running";
  if (job === "waiting") return queuePaused ? "paused" : "queued";
  if (job === "failed") return "failed";
  return hasResearch ? "done" : "none";
}

export const isResearchState = (value: unknown): value is ResearchState =>
  typeof value === "string" && (RESEARCH_STATES as readonly string[]).includes(value);
