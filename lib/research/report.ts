import { type AiMember, needsChatGptSignIn } from "@/lib/ai";
import { profileFrom } from "@/lib/ai/profile";
import { priceFrom } from "@/lib/ai/price";
import type { Confidence, DrinkStatus, GrapeSource, PriceEstimate, ResearchSource, WineProfile } from "@/lib/ai/types";
import { type Db, type Research, type ResearchPauseReason, getLatestResearchJob, getResearchPause, listResearch } from "@/lib/db";
import type { WindowDate } from "./own-dates";
import { getCurrentResearch } from "./pipeline";
import { isResearchQueued } from "./queue";
import { type ResearchState, researchStateOf } from "./state";
import type { DrinkingWindow } from "./status";

/** One research result, as the app shows it. Who ran it stays on the server. */
export type ResearchEntry = {
  id: number;
  readyFrom: number | null;
  peak: number | null;
  drinkBy: number | null;
  rung: number;
  confidence: Confidence;
  reason: string;
  sources: ResearchSource[];
  /** "About this wine" from the same research. Null (or left out) when it found nothing reliable. */
  profile?: WineProfile | null;
  /** Where the grapes come from, for a wine labeled with a whole state or country; empty (or left out) otherwise. */
  grapeSources?: GrapeSource[];
  /** The estimated retail price per bottle from the same research. Null (or left out) when it found no reliable price. */
  price?: PriceEstimate | null;
  createdAt: string;
};

/** Everything a screen needs about one wine's research. The body of `GET /api/wines/:id/research`. */
export type ResearchReport = {
  /** Where the wine stands today, by the dates in force. */
  status: DrinkStatus | null;
  /** True while research for the wine is waiting or running. False while the queue is paused: nothing is under way. */
  researching: boolean;
  /** Where the research stands: waiting, running, paused, done, failed, or never asked for. */
  state: ResearchState;
  /** Why the queue has stopped, while this wine is waiting on it; null otherwise. */
  paused: ResearchPauseReason | null;
  /**
   * True when research is off for the person asking until they sign in with
   * ChatGPT on the host. Left out otherwise.
   */
  signIn?: boolean;
  /** The dates in force: the person's own where they set one, the researched ones otherwise. */
  window: DrinkingWindow;
  /** Which of those dates are the person's own. */
  own: Record<WindowDate, boolean>;
  /** The newest research, with the dates as researched; null until the wine has been researched. */
  research: ResearchEntry | null;
  /** Every research result, newest first; the first is `research`. */
  history: ResearchEntry[];
};

const entry = (row: Research): ResearchEntry => ({
  id: row.id,
  readyFrom: row.readyFrom,
  peak: row.peak,
  drinkBy: row.drinkBy,
  rung: row.rung,
  confidence: row.confidence,
  reason: row.reason,
  sources: row.sources,
  profile: profileFrom(row.profile),
  grapeSources: row.grapeSources,
  price: priceFrom(row.price),
  createdAt: row.createdAt,
});

/** `asker` is the household member the report is for; with it, the report says whether research is off for them. */
export function researchReport(db: Db, wineId: number, today: Date = new Date(), asker?: AiMember): ResearchReport {
  const { research, window, own, status } = getCurrentResearch(db, wineId, today);
  const pause = getResearchPause(db);
  const state = researchStateOf(getLatestResearchJob(db, wineId)?.status, research !== null, Boolean(pause));
  return {
    status,
    researching: isResearchQueued(db, wineId) && !pause,
    state,
    paused: state === "paused" && pause ? pause.reason : null,
    ...(asker && needsChatGptSignIn(process.env, asker) ? { signIn: true } : {}),
    window,
    own,
    research: research && entry(research),
    history: listResearch(db, wineId).map(entry),
  };
}
