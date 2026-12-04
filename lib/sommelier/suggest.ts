import type { AiProvider, CellarBottle, Occasion } from "@/lib/ai/types";
import { cellarInventory } from "@/lib/cellar/inventory";
import type { CellarWine } from "@/lib/cellar/list";
import { placesByBottle } from "@/lib/cabinet/addresses";
import { reachRank } from "@/lib/cabinet/layout";
import { type Db, getBottle, getWine, listBottles } from "@/lib/db";

/** How many wines are suggested at most. */
export const MAX_SUGGESTIONS = 3;

/** One suggested bottle: the wine as the cellar list shows it, and why. */
export type Suggestion = {
  /** A bottle of the wine that is in the cellar now. */
  bottleId: number;
  wine: CellarWine;
  /** A short reason for this pick. */
  reason: string;
  /** Where that bottle sits in the cabinet, when noted: "Middle rack, row 7, left side, front". */
  place?: string | null;
};

/**
 * The bottles the provider chooses from: one for each wine in the cellar (the
 * one a hand reaches first, as `reachRank` orders them, then the one added
 * first), with where the wine stands today. Wines come in the order
 * of the cellar list, most urgent first. Consumed bottles are never offered.
 */
export function bottlesOnOffer(
  db: Db,
  today: Date = new Date(),
): { bottle: CellarBottle; wine: CellarWine; place: string | null }[] {
  // The bottle a hand reaches first, oldest first among equals.
  const spots = placesByBottle(db);
  const depthOf = (id: number) => reachRank(spots.get(id)?.position);
  const firstBottle = new Map<number, number>();
  const inCellar = listBottles(db, { status: "in_cellar" }).sort((a, b) => depthOf(a.id) - depthOf(b.id));
  for (const bottle of inCellar) {
    if (!firstBottle.has(bottle.wineId)) firstBottle.set(bottle.wineId, bottle.id);
  }
  return cellarInventory(db, today).flatMap((wine) => {
    const bottleId = firstBottle.get(wine.id);
    if (bottleId === undefined) return [];
    return [
      {
        wine,
        place: spots.get(bottleId)?.address ?? null,
        bottle: {
          bottleId,
          status: wine.status,
          wine: {
            producer: wine.producer,
            name: wine.name,
            vintage: wine.vintage,
            appellation: wine.appellation,
            region: wine.region,
            country: wine.country,
            grapes: wine.grapes,
            colour: wine.colour,
            style: getWine(db, wine.id)?.style ?? null,
          },
        },
      },
    ];
  });
}

/**
 * "What should we open?": asks the provider to pick from the cellar for an
 * occasion. Preferring Peak and Drink up and leaving Hold alone unless asked
 * is the provider's part; this makes sure of the rest whatever it answers:
 * only bottles that were offered and are still in the cellar, one of each
 * wine, and no more than `MAX_SUGGESTIONS`.
 */
export async function suggestBottles(
  db: Db,
  provider: AiProvider,
  occasion: Occasion,
  today: Date = new Date(),
): Promise<Suggestion[]> {
  const offered = bottlesOnOffer(db, today);
  if (offered.length === 0) return [];

  const { picks } = await provider.recommend(
    offered.map(({ bottle }) => bottle),
    { ...occasion, maxPicks: MAX_SUGGESTIONS },
  );

  const byBottle = new Map(offered.map((entry) => [entry.bottle.bottleId, entry]));
  const wines = new Set<number>();
  const suggestions: Suggestion[] = [];
  for (const pick of picks) {
    if (suggestions.length >= MAX_SUGGESTIONS) break;
    const entry = byBottle.get(pick.bottleId);
    if (!entry || wines.has(entry.wine.id)) continue;
    // Someone may have opened it while the provider was thinking.
    if (getBottle(db, pick.bottleId)?.status !== "in_cellar") continue;
    wines.add(entry.wine.id);
    suggestions.push({
      bottleId: pick.bottleId,
      wine: entry.wine,
      reason: String(pick.reason ?? "").trim() || "A good match for the occasion.",
      place: entry.place,
    });
  }
  return suggestions;
}
