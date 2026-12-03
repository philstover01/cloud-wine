/**
 * Research fills in what the label did not say. A front label often leaves
 * out the appellation, the region, the country and the grapes; when research
 * finds them, they are written to the wine, but only into details that are
 * empty, and marked as "from research" (`wines.from_research`).
 */
import type { ResearchResult } from "@/lib/ai/types";
import { type Clock, type Db, type Wine, getWine, systemClock, transaction, updateWine } from "@/lib/db";
import { lookupOrigin } from "@/lib/origins/lookup";
import { placeWine, researchedPointFor } from "@/lib/origins/place";
import { RESEARCHED_FIELDS, type ResearchedField, detailsToFill, fillsPlace } from "@/lib/wines/from-research";

/**
 * Writes what a research result found to the wine: its empty details, and its
 * point on the map.
 *
 * - A detail a person typed or confirmed is never changed, nor is one an
 *   earlier research filled.
 * - When a place is filled in, the bundled table of places is asked again
 *   with the fuller place, and its point is the wine's from then on (as when
 *   a person edits the place). When the table does not have it, a wine with
 *   no point takes the research's, and one that has a point keeps it.
 * - When no place is filled in, the point is settled as before (`placeWine`).
 *
 * Returns the wine as it now stands, or undefined when it is not on the list.
 */
export function fillFromResearch(
  db: Db,
  wineId: number,
  result: Pick<ResearchResult, "origin" | "details">,
  clock: Clock = systemClock,
): Wine | undefined {
  return transaction(db, (tx) => {
    const wine = getWine(tx, wineId);
    if (!wine) return undefined;

    const fill = detailsToFill(wine, result.details);
    const filled = RESEARCHED_FIELDS.filter((field) => fill[field] !== undefined);
    if (filled.length === 0) return placeWine(tx, wineId, result.origin, clock);

    const fromResearch: ResearchedField[] = RESEARCHED_FIELDS.filter(
      (field) => wine.fromResearch.includes(field) || filled.includes(field),
    );
    const after = { ...wine, ...fill };
    const hasPoint = wine.lat !== null && wine.lng !== null;
    const point = fillsPlace(fill)
      ? (lookupOrigin(after) ?? (hasPoint ? null : researchedPointFor(after, result.origin)))
      : hasPoint
        ? null
        : (lookupOrigin(after) ?? researchedPointFor(after, result.origin));

    return (
      updateWine(tx, wineId, { ...fill, fromResearch, ...(point ? { lat: point.lat, lng: point.lng } : {}) }, clock) ?? wine
    );
  });
}
