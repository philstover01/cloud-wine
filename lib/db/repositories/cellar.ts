import { and, count, desc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Research, type Wine, bottles, photos, research, wines } from "../schema";

/** One wine with bottles in the cellar, and what is needed to say where it stands. */
export type CellarRow = {
  wine: Wine;
  /** Bottles of the wine in the cellar now. Never zero. */
  bottles: number;
  /** The newest research a provider found, if any. */
  research: Research | null;
  /** The dates a person set by hand as they stand (null where left to the research), if they ever set any. */
  own: { readyFrom: number | null; peak: number | null; drinkBy: number | null } | null;
  /** The newest label photo of the wine, relative to DATA_DIR. */
  photoPath: string | null;
};

/**
 * Every wine with at least one bottle in the cellar, in no particular order.
 * Three queries however many wines there are.
 */
export function listCellar(db: Db): CellarRow[] {
  const inCellar = db
    .select({ wine: wines, bottles: count(bottles.id) })
    .from(wines)
    .innerJoin(bottles, and(eq(bottles.wineId, wines.id), eq(bottles.status, "in_cellar")))
    .groupBy(wines.id)
    .all();
  if (inCellar.length === 0) return [];

  // Newest first, so the first row seen for a wine of each kind is the one in force.
  const found = new Map<number, Research>();
  const byHand = new Map<number, Research>();
  for (const row of db.select().from(research).orderBy(desc(research.createdAt), desc(research.id)).all()) {
    const kind = row.overridden ? byHand : found;
    if (!kind.has(row.wineId)) kind.set(row.wineId, row);
  }

  const photoOf = new Map<number, string>();
  const labelPhotos = db
    .select({ wineId: bottles.wineId, path: photos.path })
    .from(photos)
    .innerJoin(bottles, eq(photos.bottleId, bottles.id))
    .orderBy(desc(photos.id))
    .all();
  for (const photo of labelPhotos) if (!photoOf.has(photo.wineId)) photoOf.set(photo.wineId, photo.path);

  return inCellar.map(({ wine, bottles: bottleCount }) => {
    const hand = byHand.get(wine.id);
    return {
      wine,
      bottles: bottleCount,
      research: found.get(wine.id) ?? null,
      own: hand ? { readyFrom: hand.readyFrom, peak: hand.peak, drinkBy: hand.drinkBy } : null,
      photoPath: photoOf.get(wine.id) ?? null,
    };
  });
}
