import { asc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type ResearchedField, type Wine, type WineColour, wines } from "../schema";

export type WineInput = {
  producer: string;
  name: string;
  /** Null or omitted means non-vintage. */
  vintage?: number | null;
  appellation?: string | null;
  region?: string | null;
  subRegion?: string | null;
  country?: string | null;
  vineyard?: string | null;
  grapes?: string[];
  colour?: WineColour | null;
  style?: string | null;
  lat?: number | null;
  lng?: number | null;
  /** The details research filled in. Omitted means none. */
  fromResearch?: ResearchedField[];
};

export function createWine(db: Db, input: WineInput, clock: Clock = systemClock): Wine {
  const now = timestamp(clock);
  return db
    .insert(wines)
    .values({ ...input, grapes: input.grapes ?? [], createdAt: now, updatedAt: now })
    .returning()
    .get();
}

export function getWine(db: Db, id: number): Wine | undefined {
  return db.select().from(wines).where(eq(wines.id, id)).get();
}

/** All wines, by producer, then name, then vintage. */
export function listWines(db: Db): Wine[] {
  return db.select().from(wines).orderBy(asc(wines.producer), asc(wines.name), asc(wines.vintage)).all();
}

export function updateWine(
  db: Db,
  id: number,
  changes: Partial<WineInput>,
  clock: Clock = systemClock,
): Wine | undefined {
  return db
    .update(wines)
    .set({ ...changes, updatedAt: timestamp(clock) })
    .where(eq(wines.id, id))
    .returning()
    .get();
}
