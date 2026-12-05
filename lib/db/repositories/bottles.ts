import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type Bottle, type BottleStatus, bottlePlaces, bottles } from "../schema";

export type BottleInput = {
  wineId: number;
  status?: BottleStatus;
  addedAt?: string;
  consumedAt?: string | null;
  rating?: number | null;
  note?: string | null;
  /** What was paid for the bottle, in US cents; null when not noted. */
  paidCents?: number | null;
};

export type BottleFilter = {
  wineId?: number;
  status?: BottleStatus;
};

export function addBottle(db: Db, input: BottleInput, clock: Clock = systemClock): Bottle {
  return db
    .insert(bottles)
    .values({ ...input, addedAt: input.addedAt ?? timestamp(clock) })
    .returning()
    .get();
}

export function getBottle(db: Db, id: number): Bottle | undefined {
  return db.select().from(bottles).where(eq(bottles.id, id)).get();
}

/** Bottles in the order they were added, optionally for one wine or one status. */
export function listBottles(db: Db, filter: BottleFilter = {}): Bottle[] {
  const conditions = [
    filter.wineId === undefined ? undefined : eq(bottles.wineId, filter.wineId),
    filter.status === undefined ? undefined : eq(bottles.status, filter.status),
  ];
  return db
    .select()
    .from(bottles)
    .where(and(...conditions))
    .orderBy(asc(bottles.addedAt), asc(bottles.id))
    .all();
}

export function updateBottle(
  db: Db,
  id: number,
  changes: Partial<Omit<BottleInput, "wineId">>,
): Bottle | undefined {
  // A bottle that leaves the cellar leaves its place in the cabinet with it.
  if (changes.status !== undefined && changes.status !== "in_cellar") {
    db.delete(bottlePlaces).where(eq(bottlePlaces.bottleId, id)).run();
  }
  return db.update(bottles).set(changes).where(eq(bottles.id, id)).returning().get();
}

/** Removes a bottle and its photo records. For corrections; drinking a bottle is an update. */
export function deleteBottle(db: Db, id: number): boolean {
  return db.delete(bottles).where(eq(bottles.id, id)).returning({ id: bottles.id }).all().length > 0;
}
