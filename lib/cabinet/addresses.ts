import { type Db, listBottlePlaces, listCabinets } from "@/lib/db";
import { type LayoutCabinet, type LayoutRow, type Position, type RowShape, type Slot, placeAddress, reachOrder } from "./layout";

/**
 * The cabinets as plain data and the words for where each bottle sits. No
 * cellar list in here, so the cellar list can use it (`places.ts` uses both).
 */

const toShape = (row: { across: number; depth: number; binCapacity: number | null }): RowShape => ({
  across: row.across,
  depth: row.depth,
  bin: row.binCapacity,
});

/** The household's cabinets as plain data, sections left to right and rows top down. */
export function cabinetLayout(db: Db): LayoutCabinet[] {
  return listCabinets(db).map((cabinet) => ({
    id: cabinet.id,
    name: cabinet.name,
    sections: cabinet.sections.map((section) => ({
      id: section.id,
      name: section.name,
      rows: section.rows.map((row) => ({ id: row.id, number: row.number, ...toShape(row) })),
    })),
  }));
}

/** For each row: the row, and the words its places start with. */
export function rowIndex(cabinets: LayoutCabinet[]) {
  const named = cabinets.length > 1;
  const rows = new Map<number, { row: LayoutRow; section: string; cabinet: string | null; sectionId: number }>();
  for (const cabinet of cabinets) {
    for (const section of cabinet.sections) {
      for (const row of section.rows) {
        rows.set(row.id, { row, section: section.name, cabinet: named ? cabinet.name : null, sectionId: section.id });
      }
    }
  }
  return rows;
}

/** The words for a place, given the layout. */
export function addressIn(cabinets: LayoutCabinet[], rowId: number, slot: Slot): string | null {
  const where = rowIndex(cabinets).get(rowId);
  return where ? placeAddress({ cabinet: where.cabinet, section: where.section, row: where.row }, slot) : null;
}

/** Each wine's places, the one to reach for first first: wine id to addresses. */
export function placesByWine(db: Db): Map<number, string[]> {
  const cabinets = cabinetLayout(db);
  const rows = rowIndex(cabinets);
  const byWine = new Map<number, { bottleId: number; depth: number | null; address: string }[]>();
  for (const place of listBottlePlaces(db)) {
    const where = rows.get(place.rowId);
    if (!where) continue;
    const slot = { across: place.across, depth: place.depth };
    const list = byWine.get(place.wineId) ?? [];
    list.push({ bottleId: place.bottleId, depth: place.depth, address: placeAddress({ ...where }, slot) });
    byWine.set(place.wineId, list);
  }
  return new Map([...byWine].map(([wineId, list]) => [wineId, reachOrder(list).map((one) => one.address)]));
}

/** A bottle's place and its words. */
export type BottleSpot = { position: Position; address: string };

/** Each placed bottle's place and address, by bottle. */
export function placesByBottle(db: Db): Map<number, BottleSpot> {
  const cabinets = cabinetLayout(db);
  const rows = rowIndex(cabinets);
  const out = new Map<number, BottleSpot>();
  for (const place of listBottlePlaces(db)) {
    const where = rows.get(place.rowId);
    const slot = { across: place.across, depth: place.depth };
    if (where) out.set(place.bottleId, { position: { rowId: place.rowId, ...slot }, address: placeAddress({ ...where }, slot) });
  }
  return out;
}

