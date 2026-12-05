import type { AiProvider, DrinkStatus, WineDetails } from "@/lib/ai/types";
import {
  type Clock,
  type Db,
  type Research,
  type Wine,
  addResearch,
  getLatestResearch,
  getWine,
  systemClock,
} from "@/lib/db";
import { profileFrom } from "@/lib/ai/profile";
import { priceFrom } from "@/lib/ai/price";
import { isWholeArea } from "@/lib/origins/lookup";
import { fillFromResearch } from "./fill";
import { type WindowInForce, getOwnDates, windowInForce } from "./override";
import { drinkStatus } from "./status";

/** What the AI seam needs to know about a wine on the list. */
export function wineDetails(wine: Wine): WineDetails {
  return {
    producer: wine.producer,
    name: wine.name,
    vintage: wine.vintage,
    appellation: wine.appellation,
    region: wine.region,
    // Only when known, so the model is not asked about places the wine does not name.
    ...(wine.subRegion ? { subRegion: wine.subRegion } : {}),
    country: wine.country,
    ...(wine.vineyard ? { vineyard: wine.vineyard } : {}),
    grapes: [...wine.grapes],
    colour: wine.colour,
    style: wine.style,
  };
}

export type ResearchOptions = {
  provider: AiProvider;
  /** Who asked for the research; recorded as `research.created_by`. */
  createdBy?: string | null;
  clock?: Clock;
};

/**
 * Researches one wine and stores the result as a new row, so earlier results
 * are kept and the newest is the one in force. What the research found out
 * about the wine fills details that are empty (`fill.ts`). The research's coordinates are
 * stored on the wine when it has none and the bundled table of places does not
 * know where it is from (`lib/origins/`). Returns undefined when the wine
 * is no longer on the list (before or after the provider answered). Provider
 * errors are thrown to the caller; nothing is stored.
 */
export async function researchAndStore(db: Db, wineId: number, options: ResearchOptions): Promise<Research | undefined> {
  const wine = getWine(db, wineId);
  if (!wine) return undefined;

  const result = await options.provider.researchWine(wineDetails(wine));

  // The answer can take a while; the wine may have been removed meanwhile.
  if (!getWine(db, wineId)) return undefined;
  // Details the label left out are filled in, and a wine with no point on the map yet gets one (`fill.ts`).
  const filled = fillFromResearch(db, wineId, result, options.clock ?? systemClock) ?? wine;
  return addResearch(
    db,
    {
      wineId,
      readyFrom: result.readyFrom,
      peak: result.peak,
      drinkBy: result.drinkBy,
      rung: result.rung,
      confidence: result.confidence,
      reason: result.reason,
      sources: result.sources,
      // "About this wine" comes with each research, so researching again refreshes it.
      profile: profileFrom(result.profile),
      // Where the grapes come from is kept only for a wine whose place is a whole state or country.
      grapeSources: isWholeArea(filled) ? (result.grapeSources ?? []) : [],
      // The price estimate is refreshed with each research too; null when it found no reliable price.
      price: priceFrom(result.price),
      createdBy: options.createdBy ?? null,
    },
    options.clock ?? systemClock,
  );
}

export type CurrentResearch = WindowInForce & {
  /** The newest research for the wine, or null when it has none yet. Its dates are the researched ones. */
  research: Research | null;
  /** Hold, Ready, Peak, Drink up or Past today, by the dates in force; null when there are none. */
  status: DrinkStatus | null;
};

/**
 * Where a wine stands: its latest research, the window in force (a person's
 * own dates over the researched ones, see `override.ts`), which dates are
 * their own, and the status today. Screens should read the dates from
 * `window`, not from `research`.
 */
export function getCurrentResearch(db: Db, wineId: number, today: Date = new Date()): CurrentResearch {
  const research = getLatestResearch(db, wineId) ?? null;
  const inForce = windowInForce(research, getOwnDates(db, wineId));
  return { research, ...inForce, status: drinkStatus(inForce.window, today) };
}
