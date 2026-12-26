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
  listPhotosByPath,
  getWine,
  listBottlePlaces,
  listBottles,
  listWines,
  systemClock,
  transaction,
  updateBottle,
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
  /**
   * How many bottles of this wine to add; 1 when left out. They all share the
   * one label photo (each bottle has its own record of the same file).
   */
  quantity?: number;
  /**
   * The person said these are bottles already in the cellar that have no place
   * yet: those are used first, oldest first, and only the rest are added.
   */
  useUnplaced?: boolean;
};

export type ConfirmedBottle = {
  wine: Wine;
  /** The first of `bottles`. */
  bottle: Bottle;
  /** Every bottle this label stands for (or, when `alreadySaved`, had stood for), oldest first. */
  bottles: Bottle[];
  /** How many of `bottles` were already in the cellar, so were not added (`useUnplaced`). They come first. */
  found: number;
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
  return transaction(db, (tx) => saveOne(tx, input, clock, new Set()));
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
    // The bottles this batch has used or added, so no bottle stands for two labels.
    const claimed = new Set<number>();
    const saved = inputs.map((input) => saveOne(tx, input, clock, claimed));
    // Report each wine's count as it is once the whole batch is in.
    const counts = new Map<number, number>();
    for (const { wine } of saved) {
      if (!counts.has(wine.id)) counts.set(wine.id, listBottles(tx, { wineId: wine.id, status: "in_cellar" }).length);
    }
    return saved.map((one) => ({ ...one, bottlesInCellar: counts.get(one.wine.id) ?? one.bottlesInCellar }));
  });
}

/** A wine's bottles in the cellar with no place, oldest first, leaving out the ones already spoken for. */
function unplacedOf(tx: Db, wineId: number, claimed: ReadonlySet<number>): Bottle[] {
  const placed = new Set(listBottlePlaces(tx).map((place) => place.bottleId));
  return listBottles(tx, { wineId, status: "in_cellar" })
    .filter((bottle) => !placed.has(bottle.id) && !claimed.has(bottle.id))
    .sort((a, b) => a.id - b.id);
}

function saveOne(tx: Db, input: ConfirmedBottleInput, clock: Clock, claimed: Set<number>): ConfirmedBottle {
  const count = (wineId: number) => listBottles(tx, { wineId, status: "in_cellar" }).length;
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError("Add at least one bottle.");

  if (input.photoPath) {
    const owners = listPhotosByPath(tx, input.photoPath).flatMap((photo) => {
      const bottle = getBottle(tx, photo.bottleId);
      return bottle ? [bottle] : [];
    });
    const wine = owners[0] && getWine(tx, owners[0].wineId);
    if (wine) {
      // Answer as the first save did, near enough: the wine was a match if it has bottles from other labels.
      const matched = listBottles(tx, { wineId: wine.id }).length > owners.length;
      return { wine, bottle: owners[0], bottles: owners, found: 0, matched, alreadySaved: true, bottlesInCellar: count(wine.id) };
    }
  }

  const existing = findMatchingWine(tx, input.wine);
  // A new wine gets its point on the map from the bundled table, when the table has its place.
  const wine = existing ?? createWine(tx, { ...input.wine, ...originColumns(input.wine) }, clock);
  const found = (input.useUnplaced && existing ? unplacedOf(tx, existing.id, claimed).slice(0, quantity) : []).map((bottle) =>
    // What was paid is filled in, never written over.
    bottle.paidCents === null && input.paidCents != null ? (updateBottle(tx, bottle.id, { paidCents: input.paidCents }) ?? bottle) : bottle,
  );
  const added = Array.from({ length: quantity - found.length }, () =>
    addBottle(tx, { wineId: wine.id, paidCents: input.paidCents ?? null }, clock),
  );
  const bottles = [...found, ...added];
  for (const bottle of bottles) {
    claimed.add(bottle.id);
    if (input.photoPath) addPhoto(tx, { bottleId: bottle.id, path: input.photoPath }, clock);
  }

  return { wine, bottle: bottles[0], bottles, found: found.length, matched: existing !== undefined, alreadySaved: false, bottlesInCellar: count(wine.id) };
}
