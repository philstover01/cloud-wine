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
import { originColumns } from "@/lib/origins/place";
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
  /** What was paid for the bottle, in US cents (lib/value/money.ts); left out or null when not noted. */
  paidCents?: number | null;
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
  return transaction(db, (tx) => saveOne(tx, input, clock));
}

/**
 * Saves a batch of confirmed labels (rapid add), in the order given. All or
 * nothing. Each label is matched against the list as it stands after the ones
 * before it, so the same wine photographed twice is two bottles of one wine.
 */
export function saveConfirmedBottles(
  db: Db,
  inputs: readonly ConfirmedBottleInput[],
  clock: Clock = systemClock,
): ConfirmedBottle[] {
  return transaction(db, (tx) => {
    const saved = inputs.map((input) => saveOne(tx, input, clock));
    // Report each wine's count as it is once the whole batch is in.
    const counts = new Map<number, number>();
    for (const { wine } of saved) {
      if (!counts.has(wine.id)) counts.set(wine.id, listBottles(tx, { wineId: wine.id, status: "in_cellar" }).length);
    }
    return saved.map((one) => ({ ...one, bottlesInCellar: counts.get(one.wine.id) ?? one.bottlesInCellar }));
  });
}

function saveOne(tx: Db, input: ConfirmedBottleInput, clock: Clock): ConfirmedBottle {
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
  // A new wine gets its point on the map from the bundled table, when the table has its place.
  const wine = existing ?? createWine(tx, { ...input.wine, ...originColumns(input.wine) }, clock);
  const bottle = addBottle(tx, { wineId: wine.id, paidCents: input.paidCents ?? null }, clock);
  if (input.photoPath) addPhoto(tx, { bottleId: bottle.id, path: input.photoPath }, clock);

  return { wine, bottle, matched: existing !== undefined, alreadySaved: false, bottlesInCellar: count(wine.id) };
}
