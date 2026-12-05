import { type Db, getBottle, getWine, listBottles, transaction, updateBottle } from "@/lib/db";

export type PaidChange =
  | { ok: true; bottles: { id: number; paidCents: number | null }[] }
  | { ok: false; reason: "not-found" | "no-bottles" | "not-this-wine" };

/**
 * Notes what was paid for bottles of a wine, in US cents (null clears it).
 * With `bottleId`, for that one bottle of the wine, in the cellar or opened;
 * without, for every bottle of it in the cellar. All or nothing.
 */
export function setPaid(db: Db, wineId: number, cents: number | null, bottleId?: number): PaidChange {
  return transaction(db, (tx): PaidChange => {
    if (!getWine(tx, wineId)) return { ok: false, reason: "not-found" };
    let ids: number[];
    if (bottleId !== undefined) {
      const bottle = getBottle(tx, bottleId);
      if (!bottle || bottle.wineId !== wineId) return { ok: false, reason: "not-this-wine" };
      ids = [bottle.id];
    } else {
      ids = listBottles(tx, { wineId, status: "in_cellar" }).map((bottle) => bottle.id);
      if (ids.length === 0) return { ok: false, reason: "no-bottles" };
    }
    for (const id of ids) updateBottle(tx, id, { paidCents: cents });
    return { ok: true, bottles: ids.map((id) => ({ id, paidCents: cents })) };
  });
}
