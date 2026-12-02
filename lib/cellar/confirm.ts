import type { WineDetails } from "@/lib/ai/types";
import {
  type Bottle,
  type Clock,
  type Db,
  type Wine,
  addBottle,
  addPhoto,
  createWine,
  getBottle,
  getPhotoByPath,
  getWine,
  listBottles,
  listWines,
  systemClock,
  transaction,
} from "@/lib/db";
import { wineIdentityKey } from "@/lib/wines/identity";

/** The wine already on the list that these details describe, if there is one. */
export function findMatchingWine(db: Db, details: Pick<WineDetails, "producer" | "name" | "vintage">): Wine | undefined {
  const key = wineIdentityKey(details);
  // A household's list is small enough to compare in memory; the oldest match wins.
  return listWines(db)
    .filter((wine) => wineIdentityKey(wine) === key)
    .sort((a, b) => a.id - b.id)[0];
}

export type ConfirmedBottleInput = {
  /** The details the person confirmed. */
  wine: WineDetails;
  /** The label photo, relative to DATA_DIR ("photos/2026/….jpg"), when there is one. */
  photoPath?: string | null;
};

export type ConfirmedBottle = {
  wine: Wine;
  bottle: Bottle;
  /** True when the wine was already on the list and only a bottle was added. */
  matched: boolean;
  /** True when this photo had already been saved, so nothing was added this time. */
  alreadySaved: boolean;
  /** Bottles of this wine in the cellar, counting this one. */
  bottlesInCellar: number;
};

/**
 * Saves a confirmed label: a bottle of an existing wine when the details match
 * one, otherwise a new wine and its first bottle. All or nothing.
 *
 * A label photo belongs to one bottle. Saving the same photo again (a double
 * tap, a retry on a bad connection) returns the bottle it already made.
 */
export function saveConfirmedBottle(db: Db, input: ConfirmedBottleInput, clock: Clock = systemClock): ConfirmedBottle {
  return transaction(db, (tx) => {
    const count = (wineId: number) => listBottles(tx, { wineId, status: "in_cellar" }).length;

    if (input.photoPath) {
      const photo = getPhotoByPath(tx, input.photoPath);
      const bottle = photo && getBottle(tx, photo.bottleId);
      const wine = bottle && getWine(tx, bottle.wineId);
      if (bottle && wine) {
        // Answer as the first save did, near enough: the wine was a match if it has other bottles.
        const matched = listBottles(tx, { wineId: wine.id }).length > 1;
        return { wine, bottle, matched, alreadySaved: true, bottlesInCellar: count(wine.id) };
      }
    }

    const existing = findMatchingWine(tx, input.wine);
    const wine = existing ?? createWine(tx, input.wine, clock);
    const bottle = addBottle(tx, { wineId: wine.id }, clock);
    if (input.photoPath) addPhoto(tx, { bottleId: bottle.id, path: input.photoPath }, clock);

    return { wine, bottle, matched: existing !== undefined, alreadySaved: false, bottlesInCellar: count(wine.id) };
  });
}
