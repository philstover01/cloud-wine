import {
  type Clock,
  type Db,
  type Wine,
  addBottle,
  createWine,
  listBottles,
  listWines,
  systemClock,
  transaction,
} from "@/lib/db";
import { originColumns } from "@/lib/origins/place";
import { wineIdentityKey } from "@/lib/wines/identity";
import type { ImportedWine } from "./read";

/** A wine from the file, set against the list as it stands. */
export type CheckedWine = ImportedWine & {
  /** The wine already on the list that this is (same producer, name and vintage), if any. */
  listed: { wineId: number; bottlesInCellar: number } | null;
};

/** Finds which wines of a file are already on the list. Saves nothing. */
export function checkImport(db: Db, wines: readonly ImportedWine[]): CheckedWine[] {
  const onList = listedByKey(db);
  const inCellar = new Map<number, number>();
  for (const bottle of listBottles(db, { status: "in_cellar" })) {
    inCellar.set(bottle.wineId, (inCellar.get(bottle.wineId) ?? 0) + 1);
  }
  return wines.map((one) => {
    const match = onList.get(wineIdentityKey(one.wine));
    return { ...one, listed: match ? { wineId: match.id, bottlesInCellar: inCellar.get(match.id) ?? 0 } : null };
  });
}

/** The oldest wine on the list for each identity, as `findMatchingWine` picks it. */
function listedByKey(db: Db): Map<string, Wine> {
  const byKey = new Map<string, Wine>();
  for (const wine of [...listWines(db)].sort((a, b) => a.id - b.id)) {
    const key = wineIdentityKey(wine);
    if (!byKey.has(key)) byKey.set(key, wine);
  }
  return byKey;
}

export type SaveImportOptions = {
  /**
   * What to do with a wine that is already on the list. False (the default)
   * leaves it as it is, so bringing the same file in twice adds nothing the
   * second time. True adds the file's bottles to it.
   */
  addToListed?: boolean;
};

export type SavedImport = {
  /** One entry per wine touched, in the shape `queueResearchForNewWines` takes. */
  saved: { wine: Wine; matched: boolean; added: number }[];
  newWines: number;
  bottles: number;
  /** Wines already on the list that were left as they are. */
  leftAlone: number;
};

/** Saves the wines of a file and their bottles. All or nothing. */
export function saveImport(
  db: Db,
  wines: readonly ImportedWine[],
  options: SaveImportOptions = {},
  clock: Clock = systemClock,
): SavedImport {
  return transaction(db, (tx) => {
    const onList = listedByKey(tx);
    const result: SavedImport = { saved: [], newWines: 0, bottles: 0, leftAlone: 0 };
    for (const one of wines) {
      const key = wineIdentityKey(one.wine);
      const existing = onList.get(key);
      if (existing && !options.addToListed) {
        result.leftAlone++;
        continue;
      }
      // A new wine gets its point on the map from the bundled table, as one added by photo or by hand does.
      const wine = existing ?? createWine(tx, { ...one.wine, ...originColumns(one.wine) }, clock);
      if (!existing) {
        onList.set(key, wine);
        result.newWines++;
      }
      for (let i = 0; i < one.quantity; i++) addBottle(tx, { wineId: wine.id }, clock);
      result.bottles += one.quantity;
      result.saved.push({ wine, matched: existing !== undefined, added: one.quantity });
    }
    return result;
  });
}
