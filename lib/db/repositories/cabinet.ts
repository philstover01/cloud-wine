import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import {
  type BottlePlace,
  type Cabinet,
  type CabinetRow,
  type CabinetSection,
  bottlePlaces,
  bottles,
  cabinetRows,
  cabinetSections,
  cabinets,
} from "../schema";

/** A row's shape as saved: `across` by `depth` slots, or a bin of `binCapacity`. */
export type CabinetRowInput = { across: number; depth: number; binCapacity: number | null };

export type CabinetTree = Cabinet & { sections: (CabinetSection & { rows: CabinetRow[] })[] };

/** Every cabinet with its sections (left to right) and their rows (top down). Three queries. */
export function listCabinets(db: Db): CabinetTree[] {
  const all = db.select().from(cabinets).orderBy(asc(cabinets.position), asc(cabinets.id)).all();
  const sections = db.select().from(cabinetSections).orderBy(asc(cabinetSections.position), asc(cabinetSections.id)).all();
  const rows = db.select().from(cabinetRows).orderBy(asc(cabinetRows.number)).all();
  return all.map((cabinet) => ({
    ...cabinet,
    sections: sections
      .filter((section) => section.cabinetId === cabinet.id)
      .map((section) => ({ ...section, rows: rows.filter((row) => row.sectionId === section.id) })),
  }));
}

export function getCabinet(db: Db, id: number): Cabinet | undefined {
  return db.select().from(cabinets).where(eq(cabinets.id, id)).get();
}

export function getCabinetSection(db: Db, id: number): CabinetSection | undefined {
  return db.select().from(cabinetSections).where(eq(cabinetSections.id, id)).get();
}

export function getCabinetRow(db: Db, id: number): CabinetRow | undefined {
  return db.select().from(cabinetRows).where(eq(cabinetRows.id, id)).get();
}

export function listSectionRows(db: Db, sectionId: number): CabinetRow[] {
  return db.select().from(cabinetRows).where(eq(cabinetRows.sectionId, sectionId)).orderBy(asc(cabinetRows.number)).all();
}

export function createCabinet(db: Db, name: string, clock: Clock = systemClock): Cabinet {
  const position = db.select().from(cabinets).all().length;
  return db.insert(cabinets).values({ name, position, createdAt: timestamp(clock) }).returning().get();
}

export function renameCabinet(db: Db, id: number, name: string): Cabinet | undefined {
  return db.update(cabinets).set({ name }).where(eq(cabinets.id, id)).returning().get();
}

/** Removes a cabinet, its sections and rows, and the places of any bottles in them. */
export function deleteCabinet(db: Db, id: number): boolean {
  return db.delete(cabinets).where(eq(cabinets.id, id)).returning({ id: cabinets.id }).all().length > 0;
}

/** Adds a section at the right-hand end of a cabinet, with its rows from the top. */
export function createCabinetSection(
  db: Db,
  cabinetId: number,
  name: string,
  rows: CabinetRowInput[],
  clock: Clock = systemClock,
): CabinetSection {
  const position = db.select().from(cabinetSections).where(eq(cabinetSections.cabinetId, cabinetId)).all().length;
  const section = db
    .insert(cabinetSections)
    .values({ cabinetId, name, position, createdAt: timestamp(clock) })
    .returning()
    .get();
  if (rows.length > 0) {
    db.insert(cabinetRows)
      .values(rows.map((row, index) => ({ sectionId: section.id, number: index + 1, ...row })))
      .run();
  }
  return section;
}

/**
 * Renames a section and gives it these rows from the top. Rows that stay keep
 * their identity (and the bottles placed in them); rows past the new count go,
 * with the places in them. Callers check first that no bottle would be lost.
 */
export function updateCabinetSection(db: Db, id: number, name: string, rows: CabinetRowInput[]): void {
  db.update(cabinetSections).set({ name }).where(eq(cabinetSections.id, id)).run();
  const existing = listSectionRows(db, id);
  for (const row of existing) {
    const shape = rows[row.number - 1];
    if (!shape) db.delete(cabinetRows).where(eq(cabinetRows.id, row.id)).run();
    else db.update(cabinetRows).set(shape).where(eq(cabinetRows.id, row.id)).run();
  }
  const added = rows.slice(existing.length).map((shape, index) => ({ sectionId: id, number: existing.length + index + 1, ...shape }));
  if (added.length > 0) db.insert(cabinetRows).values(added).run();
}

export function deleteCabinetSection(db: Db, id: number): boolean {
  return db.delete(cabinetSections).where(eq(cabinetSections.id, id)).returning({ id: cabinetSections.id }).all().length > 0;
}

/** Where every bottle in the cellar sits, with the wine it is. Opened bottles have no place. */
export function listBottlePlaces(db: Db): (BottlePlace & { wineId: number })[] {
  return db
    .select({
      bottleId: bottlePlaces.bottleId,
      rowId: bottlePlaces.rowId,
      across: bottlePlaces.across,
      depth: bottlePlaces.depth,
      updatedAt: bottlePlaces.updatedAt,
      wineId: bottles.wineId,
    })
    .from(bottlePlaces)
    .innerJoin(bottles, and(eq(bottles.id, bottlePlaces.bottleId), eq(bottles.status, "in_cellar")))
    .orderBy(asc(bottlePlaces.bottleId))
    .all();
}

export function getBottlePlace(db: Db, bottleId: number): BottlePlace | undefined {
  return db.select().from(bottlePlaces).where(eq(bottlePlaces.bottleId, bottleId)).get();
}

/**
 * Puts a bottle in a place, or moves it there. The database refuses a slot
 * that already holds another bottle (`bottle_places_slot_idx`).
 */
export function setBottlePlace(
  db: Db,
  bottleId: number,
  place: { rowId: number; across: number | null; depth: number | null },
  clock: Clock = systemClock,
): BottlePlace {
  const values = { ...place, updatedAt: timestamp(clock) };
  return db
    .insert(bottlePlaces)
    .values({ bottleId, ...values })
    .onConflictDoUpdate({ target: bottlePlaces.bottleId, set: values })
    .returning()
    .get();
}

/** Takes bottles out of their places (the bottles stay in the cellar unless the caller changes that). */
export function clearBottlePlaces(db: Db, bottleIds: number[]): number {
  if (bottleIds.length === 0) return 0;
  return db.delete(bottlePlaces).where(inArray(bottlePlaces.bottleId, bottleIds)).returning().all().length;
}
