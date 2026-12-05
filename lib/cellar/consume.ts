import {
  type Bottle,
  type Clock,
  type Db,
  getBottle,
  getBottlePlace,
  getWine,
  listBottles,
  removeBottleFromEvents,
  systemClock,
  transaction,
  updateBottle,
} from "@/lib/db";
import { reachRank } from "@/lib/cabinet/layout";
import { type ConsumedChanges, dayKey, middayOf } from "./consumed-details";

/** A bottle that has been drunk, as the routes answer with it. */
export type DrunkBottle = {
  id: number;
  wineId: number;
  /** When it was drunk: ISO 8601, UTC. */
  consumedAt: string;
  /** The same as a calendar day where the app runs: "2026-12-02". */
  drunkOn: string;
  rating: number | null;
  note: string | null;
};

export type Consumed =
  | { ok: true; bottle: DrunkBottle; bottlesInCellar: number }
  | { ok: false; reason: "not-found" | "none-in-cellar" };

export type ChangedBottle =
  | { ok: true; bottle: DrunkBottle; bottlesInCellar: number }
  | { ok: false; reason: "not-found" | "not-drunk" };

export type PutBack = { ok: true; wineId: number; bottlesInCellar: number } | { ok: false; reason: "not-found" };

const countInCellar = (db: Db, wineId: number) => listBottles(db, { wineId, status: "in_cellar" }).length;

function drunk(bottle: Bottle): DrunkBottle {
  const consumedAt = bottle.consumedAt ?? bottle.addedAt;
  return {
    id: bottle.id,
    wineId: bottle.wineId,
    consumedAt,
    drunkOn: dayKey(new Date(consumedAt)),
    rating: bottle.rating,
    note: bottle.note,
  };
}

/**
 * Marks one bottle of a wine as drunk, now. Bottles of a wine are alike, so
 * the one a hand reaches first in the cabinet goes (`reachRank`: one at the
 * front, then one with no place noted, then ones further back), and among
 * those the one that has been in the cellar longest. Its place is freed.
 */
export function consumeBottle(db: Db, wineId: number, clock: Clock = systemClock): Consumed {
  return transaction(db, (tx): Consumed => {
    if (!getWine(tx, wineId)) return { ok: false, reason: "not-found" };
    const depthOf = (bottle: Bottle) => reachRank(getBottlePlace(tx, bottle.id));
    // listBottles gives the oldest first, and the sort keeps that order among equals.
    const [oldest] = listBottles(tx, { wineId, status: "in_cellar" })
      .map((bottle) => ({ bottle, depth: depthOf(bottle) }))
      .sort((a, b) => a.depth - b.depth)
      .map(({ bottle }) => bottle);
    if (!oldest) return { ok: false, reason: "none-in-cellar" };
    const bottle = updateBottle(tx, oldest.id, { status: "consumed", consumedAt: clock().toISOString() })!;
    return { ok: true, bottle: drunk(bottle), bottlesInCellar: countInCellar(tx, wineId) };
  });
}

/**
 * Changes the day a drunk bottle was drunk, its rating or its note. The day
 * is kept as midday where the app runs; naming the day it already has leaves
 * the exact time alone.
 */
export function changeConsumed(db: Db, bottleId: number, changes: ConsumedChanges): ChangedBottle {
  return transaction(db, (tx): ChangedBottle => {
    const before = getBottle(tx, bottleId);
    if (!before) return { ok: false, reason: "not-found" };
    if (before.status !== "consumed") return { ok: false, reason: "not-drunk" };

    const set: { consumedAt?: string; rating?: number | null; note?: string | null } = {};
    if (changes.drunkOn !== undefined && changes.drunkOn !== drunk(before).drunkOn) {
      const midday = middayOf(changes.drunkOn);
      if (!midday) throw new RangeError("Give the day it was opened.");
      set.consumedAt = midday.toISOString();
    }
    if (changes.rating !== undefined) set.rating = changes.rating;
    if (changes.note !== undefined) set.note = changes.note;

    const bottle = Object.keys(set).length > 0 ? updateBottle(tx, bottleId, set)! : before;
    return { ok: true, bottle: drunk(bottle), bottlesInCellar: countInCellar(tx, bottle.wineId) };
  });
}

/**
 * Undo: the bottle goes back in the cellar as if it had never been drunk, so
 * its rating and note go too, and it leaves any event it was opened at. Putting back a bottle that is already in the
 * cellar changes nothing (a second tap on Undo is not a mistake).
 */
export function putBackBottle(db: Db, bottleId: number): PutBack {
  return transaction(db, (tx): PutBack => {
    const before = getBottle(tx, bottleId);
    if (!before) return { ok: false, reason: "not-found" };
    if (before.status !== "in_cellar") {
      updateBottle(tx, bottleId, { status: "in_cellar", consumedAt: null, rating: null, note: null });
      removeBottleFromEvents(tx, bottleId);
    }
    return { ok: true, wineId: before.wineId, bottlesInCellar: countInCellar(tx, before.wineId) };
  });
}
