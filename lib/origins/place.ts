/**
 * Keeps each wine's point on the map (`wines.lat`, `wines.lng`) in step with
 * its place. The bundled table comes first, so every wine of one appellation
 * shares one point; research supplies a point only for places the table does
 * not have.
 */
import { type Clock, type Db, type Wine, getWine, listWines, systemClock, updateWine } from "@/lib/db";
import { type Coordinates, type Place, isValidCoordinates, isWholeArea, lookupOrigin, samePlace } from "./lookup";

/** A point from research, with what it is the location of when the research said. */
export type ResearchedPoint = Coordinates & { basis?: "producer" | "appellation" | "region" };

/**
 * Whether a researched point may stand for this wine. When the wine's place is
 * a whole state or country, a point for "the appellation" is the middle of
 * that area, which is not where the wine is from: only the producer's location
 * or a smaller wine region's is taken.
 */
export function researchedPointFor(place: Place, researched: ResearchedPoint | null): Coordinates | null {
  if (!isValidCoordinates(researched)) return null;
  if (isWholeArea(place) && researched.basis !== "producer" && researched.basis !== "region") return null;
  return { lat: researched.lat, lng: researched.lng };
}

const hasOrigin = (wine: Pick<Wine, "lat" | "lng">) => wine.lat !== null && wine.lng !== null;

/** The table's point for these details, as the two columns of a wine, or nothing to set. */
export function originColumns(place: Place): { lat: number; lng: number } | Record<string, never> {
  const origin = lookupOrigin(place);
  return origin ? { lat: origin.lat, lng: origin.lng } : {};
}

/**
 * The columns to set when a wine's details are edited. A place the table has
 * gets the table's point. A place it does not have keeps the point the wine
 * already had if the place is unchanged, and loses it otherwise: the old point
 * was for somewhere else, and the next research can supply a new one.
 */
export function originColumnsAfterEdit(before: Wine, after: Place): { lat?: number | null; lng?: number | null } {
  const origin = lookupOrigin(after);
  if (origin) return { lat: origin.lat, lng: origin.lng };
  return samePlace(before, after) ? {} : { lat: null, lng: null };
}

/**
 * Gives a wine without a point one: the table's when it has the place (so a
 * wine from "California" gets the table's point for California, whatever the
 * research found), otherwise the one the research supplied, when that is a
 * real point and may stand for the wine (`researchedPointFor`). A wine that
 * already has a point is left alone. Returns the wine as it now stands.
 */
export function placeWine(
  db: Db,
  wineId: number,
  researched: ResearchedPoint | null = null,
  clock: Clock = systemClock,
): Wine | undefined {
  const wine = getWine(db, wineId);
  if (!wine || hasOrigin(wine)) return wine;
  const origin = lookupOrigin(wine) ?? researchedPointFor(wine, researched);
  if (!origin) return wine;
  return updateWine(db, wineId, { lat: origin.lat, lng: origin.lng }, clock) ?? wine;
}

/**
 * Gives every wine without a point the table's point for its place, where the
 * table has it. Run when the server starts, so wines saved before the table
 * existed (or before a place was added to it) appear on the map. Returns how
 * many wines were placed.
 */
export function placeWinesFromTable(db: Db, clock: Clock = systemClock): number {
  let placed = 0;
  for (const wine of listWines(db)) {
    if (hasOrigin(wine)) continue;
    const origin = lookupOrigin(wine);
    if (!origin) continue;
    updateWine(db, wine.id, { lat: origin.lat, lng: origin.lng }, clock);
    placed += 1;
  }
  return placed;
}
