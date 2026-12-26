import type { WineDetails } from "@/lib/ai/types";
import { type ConfirmedBottle, saveConfirmedBottles } from "@/lib/cellar/confirm";
import { type Clock, type Db, listBottlePlaces, setBottlePlace, systemClock, transaction } from "@/lib/db";
import { cabinetLayout, rowIndex } from "./addresses";
import { type Slot, placeAddress, placeIsFree, slotFits } from "./layout";

/**
 * Saving a stretch of "Walk the rack": each bottle confirmed, put in the
 * cellar (unless it is one already there with no place) and in the place it was found, all together or not at all.
 */

export { MAX_WALK_SAVE } from "./walk";

export type WalkBottleInput = {
  wine: WineDetails;
  /** The label photo, relative to DATA_DIR ("photos/2026/….jpg"); null for "Same wine as the last one". */
  photoPath: string | null;
  /** The person said this is a bottle already in the cellar with no place: it is given this one, and none is added. */
  useUnplaced?: boolean;
  rowId: number;
  slot: Slot;
};

export type WalkSaved =
  | { ok: true; saved: (ConfirmedBottle & { address: string })[] }
  | { ok: false; reason: "no-such-place" | "taken" | "full"; index: number };

class PlaceRefused extends Error {
  constructor(
    readonly reason: "no-such-place" | "taken" | "full",
    readonly index: number,
  ) {
    super(reason);
  }
}

/**
 * Saves the bottles of a walk in order. A place that is not in the cabinet,
 * a slot that already holds another bottle (or is named twice), or a full bin
 * refuses the whole save, and the answer says which bottle it was. No slot
 * ever ends up holding two bottles.
 */
export function saveWalkBottles(db: Db, inputs: readonly WalkBottleInput[], clock: Clock = systemClock): WalkSaved {
  try {
    return transaction(db, (tx): WalkSaved => {
      const rows = rowIndex(cabinetLayout(tx));
      // Check every place before anything is written, so a refusal names the first bad one.
      for (const [index, input] of inputs.entries()) {
        const where = rows.get(input.rowId);
        if (!where) throw new PlaceRefused("no-such-place", index);
        if (!slotFits(where.row, input.slot)) throw new PlaceRefused("no-such-place", index);
      }
      const saved = saveConfirmedBottles(
        tx,
        inputs.map((input) => ({ wine: input.wine, photoPath: input.photoPath, useUnplaced: input.useUnplaced })),
        clock,
      );
      return {
        ok: true,
        saved: saved.map((one, index) => {
          const input = inputs[index];
          const where = rows.get(input.rowId)!;
          // Read the places as they stand, counting the bottles of this save already placed.
          if (!placeIsFree(where.row, input.slot, listBottlePlaces(tx), one.bottle.id)) {
            throw new PlaceRefused(where.row.bin !== null ? "full" : "taken", index);
          }
          setBottlePlace(tx, one.bottle.id, { rowId: input.rowId, ...input.slot }, clock);
          return { ...one, address: placeAddress({ cabinet: where.cabinet, section: where.section, row: where.row }, input.slot) };
        }),
      };
    });
  } catch (cause) {
    if (cause instanceof PlaceRefused) return { ok: false, reason: cause.reason, index: cause.index };
    throw cause;
  }
}
