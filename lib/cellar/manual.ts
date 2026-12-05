import type { WineDetails } from "@/lib/ai/types";
import {
  type Clock,
  type Db,
  type Wine,
  addBottle,
  deleteBottle,
  getWine,
  listBottles,
  listPhotos,
  listWines,
  systemClock,
  transaction,
  updateWine,
} from "@/lib/db";
import { originColumnsAfterEdit } from "@/lib/origins/place";
import { stillFromResearch } from "@/lib/wines/from-research";
import { wineIdentityKey } from "@/lib/wines/identity";
import { saveConfirmedBottles } from "./confirm";

export type AddedByHand = {
  wine: Wine;
  /** True when the wine was already on the list and only bottles were added. */
  matched: boolean;
  /** How many bottles this added. */
  added: number;
  /** The new bottles, so each can be given a place. */
  bottleIds: number[];
  /** Bottles of this wine in the cellar, counting the new ones. */
  bottlesInCellar: number;
};

/**
 * Adds bottles of a wine that was typed in, with no label photo. The wine is
 * matched to one already on the list exactly as a confirmed label is, or
 * created. All or nothing.
 */
export function addBottlesByHand(
  db: Db,
  input: { wine: WineDetails; quantity: number; /** What each bottle cost, in US cents; null or left out when not noted. */ paidCents?: number | null },
  clock: Clock = systemClock,
): AddedByHand {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new RangeError("Add at least one bottle.");
  }
  const saved = saveConfirmedBottles(
    db,
    Array.from({ length: input.quantity }, () => ({ wine: input.wine, paidCents: input.paidCents ?? null })),
    clock,
  );
  const first = saved[0];
  return {
    wine: first.wine,
    matched: first.matched,
    added: saved.length,
    bottleIds: saved.map((one) => one.bottle.id),
    bottlesInCellar: first.bottlesInCellar,
  };
}

export type WineEdit = {
  /** New details for the wine. Left out, the details stay as they are. */
  wine?: WineDetails;
  /** How many bottles of it should be in the cellar. Left out, the count stays as it is. */
  bottlesInCellar?: number;
};

export type EditedWine =
  | { ok: true; wine: Wine; bottlesInCellar: number }
  | { ok: false; reason: "not-found" }
  /** The new producer, name and vintage are those of another wine on the list. */
  | { ok: false; reason: "duplicate"; other: Wine };

/**
 * Changes a wine's details, the number of its bottles in the cellar, or both.
 * All or nothing.
 *
 * Two wines never share a producer, name and vintage, so an edit that would
 * turn this wine into another one on the list is refused rather than merged.
 */
export function editWine(db: Db, wineId: number, edit: WineEdit, clock: Clock = systemClock): EditedWine {
  return transaction(db, (tx): EditedWine => {
    let wine = getWine(tx, wineId);
    if (!wine) return { ok: false, reason: "not-found" };

    if (edit.wine) {
      const key = wineIdentityKey(edit.wine);
      const other = listWines(tx).find((w) => w.id !== wineId && wineIdentityKey(w) === key);
      if (other) return { ok: false, reason: "duplicate", other };
      // The point on the map follows the place.
      // A detail research filled in stays marked as such only while the person leaves it as it was.
      // A detail the edit leaves out (an older form without the sub-region, say) stays as it is.
      const after = { ...wine, ...edit.wine };
      const fromResearch = stillFromResearch(wine.fromResearch, wine, after);
      wine = updateWine(tx, wineId, { ...edit.wine, fromResearch, ...originColumnsAfterEdit(wine, after) }, clock) ?? wine;
    }

    if (edit.bottlesInCellar !== undefined) {
      setBottlesInCellar(tx, wineId, edit.bottlesInCellar, clock);
    }

    return { ok: true, wine, bottlesInCellar: countInCellar(tx, wineId) };
  });
}

const countInCellar = (db: Db, wineId: number) => listBottles(db, { wineId, status: "in_cellar" }).length;

/**
 * Makes the number of this wine's bottles in the cellar equal to `quantity`.
 * Raising it adds bottles. Lowering it takes bottles off the list as a
 * correction: they are removed, not marked as drunk. Bottles without a label
 * photo go first, newest first, so photographed bottles are kept longest.
 * Consumed bottles are never touched.
 */
export function setBottlesInCellar(db: Db, wineId: number, quantity: number, clock: Clock = systemClock): void {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new RangeError("The number of bottles cannot be less than zero.");
  }
  transaction(db, (tx) => {
    const inCellar = listBottles(tx, { wineId, status: "in_cellar" });
    for (let i = inCellar.length; i < quantity; i++) addBottle(tx, { wineId }, clock);

    if (inCellar.length > quantity) {
      const newestFirst = [...inCellar].reverse();
      const withoutPhoto = newestFirst.filter((bottle) => listPhotos(tx, bottle.id).length === 0);
      const withPhoto = newestFirst.filter((bottle) => !withoutPhoto.includes(bottle));
      for (const bottle of [...withoutPhoto, ...withPhoto].slice(0, inCellar.length - quantity)) {
        deleteBottle(tx, bottle.id);
      }
    }
  });
}
