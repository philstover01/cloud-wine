import { cellarInventory } from "@/lib/cellar/inventory";
import {
  type CabinetRowInput,
  type Clock,
  type Db,
  clearBottlePlaces,
  createCabinet,
  createCabinetSection,
  deleteCabinet,
  deleteCabinetSection,
  getBottle,
  getCabinet,
  getCabinetSection,
  listBottlePlaces,
  listBottles,
  listWines,
  renameCabinet,
  setBottlePlace,
  systemClock,
  transaction,
  updateCabinetSection,
} from "@/lib/db";
import { describeWine } from "@/lib/wines/describe";
import { type BottleSpot, addressIn, cabinetLayout, placesByBottle, placesByWine, rowIndex } from "./addresses";
import {
  type CabinetPicture,
  type PlacedBottle,
  type Position,
  type RowShape,
  type Slot,
  inFrontOf,
  placeAddress,
  type RunStop,
  placeIsFree,
  reachOrder,
  rowCapacity,
  runOfPlaces,
} from "./layout";
import type { Unplaced, UnplacedWine } from "./unplaced";

/**
 * Where bottles sit: reading the cabinet, putting bottles in places, moving
 * and freeing them, and finding a wine. Words and orders are in `layout.ts`.
 */

export type { BottleSpot, CabinetPicture, PlacedBottle };
export { addressIn, cabinetLayout, placesByBottle, placesByWine };

const toInput = (row: RowShape): CabinetRowInput => ({
  across: row.bin === null ? row.across : 1,
  depth: row.bin === null ? row.depth : 1,
  binCapacity: row.bin,
});

/**
 * The cabinets and every bottle in a place, with its wine and where the wine
 * stands today (the same status as the cellar list).
 */
export function cabinetPicture(db: Db, today: Date = new Date()): CabinetPicture {
  const cabinets = cabinetLayout(db);
  const rows = rowIndex(cabinets);
  const wines = new Map(cellarInventory(db, today).map((wine) => [wine.id, wine]));
  const placed = listBottlePlaces(db).flatMap((place): PlacedBottle[] => {
    const where = rows.get(place.rowId);
    const wine = wines.get(place.wineId);
    if (!where || !wine) return [];
    const slot = { across: place.across, depth: place.depth };
    return [
      {
        bottleId: place.bottleId,
        wineId: place.wineId,
        rowId: place.rowId,
        ...slot,
        wine: describeWine(wine),
        status: wine.status,
        address: placeAddress({ cabinet: where.cabinet, section: where.section, row: where.row }, slot),
      },
    ];
  });
  return { cabinets, placed };
}

export type Assigned =
  | { ok: true; address: string }
  | { ok: false; reason: "not-found" | "not-in-cellar" | "no-such-place" | "taken" | "full" };

/**
 * Puts a bottle in the cellar in a place, or moves it there from wherever it
 * was. A slot that holds another bottle, or a full bin, is refused.
 */
export function assignPlace(db: Db, bottleId: number, rowId: number, slot: Slot, clock: Clock = systemClock): Assigned {
  return transaction(db, (tx): Assigned => {
    const bottle = getBottle(tx, bottleId);
    if (!bottle) return { ok: false, reason: "not-found" };
    if (bottle.status !== "in_cellar") return { ok: false, reason: "not-in-cellar" };
    const cabinets = cabinetLayout(tx);
    const where = rowIndex(cabinets).get(rowId);
    if (!where) return { ok: false, reason: "no-such-place" };
    const { row } = where;
    if (row.bin === null && (slot.across === null || slot.depth === null)) return { ok: false, reason: "no-such-place" };
    if (row.bin !== null) slot = { across: null, depth: null };
    const occupants = listBottlePlaces(tx);
    if (!placeIsFree(row, slot, occupants, bottleId)) {
      const fits = row.bin !== null || (slot.across! <= row.across && slot.depth! <= row.depth && slot.across! >= 1 && slot.depth! >= 1);
      if (!fits) return { ok: false, reason: "no-such-place" };
      return { ok: false, reason: row.bin !== null ? "full" : "taken" };
    }
    setBottlePlace(tx, bottleId, { rowId, ...slot }, clock);
    return { ok: true, address: placeAddress({ cabinet: where.cabinet, section: where.section, row }, slot) };
  });
}

export type PlacedRun =
  | { ok: true; placed: { bottleId: number; position: Position; address: string }[]; stopped: RunStop | null; rowNumber: number }
  | { ok: false; reason: "not-found" | "not-in-cellar" | "no-such-place" | "taken" | "full" };

/**
 * Several bottles added together go in consecutive places from the one
 * chosen (`runOfPlaces`), in the order given. Bottles past a taken place or
 * the end of the row are left with no place (any place they had is let go),
 * and the answer says why, so the
 * person can place them by hand. Refused outright when the first place is
 * not free.
 */
export function placeRun(db: Db, bottleIds: readonly number[], rowId: number, slot: Slot, clock: Clock = systemClock): PlacedRun {
  return transaction(db, (tx): PlacedRun => {
    for (const bottleId of bottleIds) {
      const bottle = getBottle(tx, bottleId);
      if (!bottle) return { ok: false, reason: "not-found" };
      if (bottle.status !== "in_cellar") return { ok: false, reason: "not-in-cellar" };
    }
    const where = rowIndex(cabinetLayout(tx)).get(rowId);
    if (!where) return { ok: false, reason: "no-such-place" };
    const { row } = where;
    const start = row.bin !== null ? { across: null, depth: null } : slot;
    if (row.bin === null && !(start.across !== null && start.depth !== null && start.across >= 1 && start.depth >= 1 && start.across <= row.across && start.depth <= row.depth)) {
      return { ok: false, reason: "no-such-place" };
    }
    const run = runOfPlaces(row, start, bottleIds.length, listBottlePlaces(tx), bottleIds);
    if (run.places.length === 0) return { ok: false, reason: row.bin !== null ? "full" : "taken" };
    // Let go of any places these bottles had first, so moving them along a row never puts two in one slot.
    clearBottlePlaces(tx, [...bottleIds]);
    const placed = run.places.map((position, index) => {
      const bottleId = bottleIds[index];
      setBottlePlace(tx, bottleId, position, clock);
      return { bottleId, position, address: placeAddress({ cabinet: where.cabinet, section: where.section, row }, position) };
    });
    return { ok: true, placed, stopped: run.stopped, rowNumber: row.number };
  });
}

/** Takes a bottle out of its place; it stays in the cellar. False when it had none. */
export function freePlace(db: Db, bottleId: number): boolean {
  return clearBottlePlaces(db, [bottleId]) > 0;
}

/** One bottle of a wine being looked for, and what is in front of it. */
export type FoundBottle = {
  bottleId: number;
  rowId: number;
  address: string;
  /** The wines in front of it on the same side, front first. Empty when it is at the front, or in a bin. */
  inFront: string[];
};

export type Found = {
  wineId: number;
  wine: string;
  /** Its placed bottles, the one to reach for first first. */
  placed: FoundBottle[];
  /** Bottles of it in the cellar with no place noted. */
  unplaced: number;
};

/** "Find this bottle": where each bottle of a wine is, and which wines are in front of it. Undefined when the wine has no bottle in the cellar. */
export function findWine(db: Db, wineId: number, today: Date = new Date()): Found | undefined {
  const wine = cellarInventory(db, today).find((one) => one.id === wineId);
  if (!wine) return undefined;
  const { placed } = cabinetPicture(db, today);
  const mine = reachOrder(placed.filter((one) => one.wineId === wineId));
  return {
    wineId,
    wine: describeWine(wine),
    placed: mine.map((bottle) => ({
      bottleId: bottle.bottleId,
      rowId: bottle.rowId,
      address: bottle.address,
      inFront: inFrontOf(bottle, placed).map((one) => one.wine),
    })),
    unplaced: wine.bottles - mine.length,
  };
}

const ADDED_DAY = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" });

/** The bottles in the cellar that have no place yet, by wine in the order of their names. */
export function unplacedBottles(db: Db): Unplaced {
  const hasRacks = cabinetLayout(db).some((cabinet) => cabinet.sections.length > 0);
  if (!hasRacks) return { hasRacks, wines: [] };
  const placed = new Set(listBottlePlaces(db).map((place) => place.bottleId));
  const names = new Map(listWines(db).map((wine) => [wine.id, wine]));
  const wines = new Map<number, UnplacedWine>();
  for (const bottle of listBottles(db, { status: "in_cellar" }).sort((a, b) => a.id - b.id)) {
    const wine = names.get(bottle.wineId);
    if (!wine || placed.has(bottle.id)) continue;
    const { producer, name, vintage } = wine;
    const one = wines.get(wine.id) ?? { wineId: wine.id, producer, name, vintage, wine: describeWine(wine), bottles: [] };
    const added = new Date(bottle.addedAt);
    one.bottles.push({ bottleId: bottle.id, addedDay: Number.isNaN(added.getTime()) ? "" : ADDED_DAY.format(added) });
    wines.set(wine.id, one);
  }
  return { hasRacks, wines: [...wines.values()].sort((a, b) => a.wine.localeCompare(b.wine, "en") || a.wineId - b.wineId) };
}

/** Row by row: how full it is. For the setup screen and the checks below. */
function placedIn(db: Db, rowIds: Set<number>) {
  return listBottlePlaces(db).filter((place) => rowIds.has(place.rowId));
}

export type SectionSaved =
  | { ok: true; sectionId: number }
  | { ok: false; reason: "not-found" }
  | { ok: false; reason: "in-use"; bottles: number };

/** Adds a cabinet, named. */
export function addCabinet(db: Db, name: string, clock: Clock = systemClock) {
  return createCabinet(db, name, clock);
}

export function changeCabinetName(db: Db, id: number, name: string): boolean {
  return renameCabinet(db, id, name) !== undefined;
}

/** Adds a section (a rack or shelf) at the right of a cabinet. */
export function addSection(db: Db, cabinetId: number, name: string, rows: RowShape[], clock: Clock = systemClock): SectionSaved {
  return transaction(db, (tx): SectionSaved => {
    if (!getCabinet(tx, cabinetId)) return { ok: false, reason: "not-found" };
    return { ok: true, sectionId: createCabinetSection(tx, cabinetId, name, rows.map(toInput), clock).id };
  });
}

/**
 * Renames a section and changes its rows. Refused while any bottle sits in a
 * place the change would take away (a row that goes, a slot past a row's new
 * size, a bin that becomes slots or shrinks below what it holds): those
 * bottles are counted so the person can move them first.
 */
export function changeSection(db: Db, sectionId: number, name: string, rows: RowShape[]): SectionSaved {
  return transaction(db, (tx): SectionSaved => {
    if (!getCabinetSection(tx, sectionId)) return { ok: false, reason: "not-found" };
    const section = cabinetLayout(tx)
      .flatMap((cabinet) => cabinet.sections)
      .find((one) => one.id === sectionId)!;
    const occupants = placedIn(tx, new Set(section.rows.map((row) => row.id)));
    let lost = 0;
    for (const row of section.rows) {
      const here = occupants.filter((one) => one.rowId === row.id);
      if (here.length === 0) continue;
      const next = rows[row.number - 1];
      if (!next) lost += here.length;
      else if (next.bin !== null) lost += row.bin === null ? here.length : Math.max(0, here.length - next.bin);
      else if (row.bin !== null) lost += here.length;
      else lost += here.filter((one) => one.across! > next.across || one.depth! > next.depth).length;
    }
    if (lost > 0) return { ok: false, reason: "in-use", bottles: lost };
    updateCabinetSection(tx, sectionId, name, rows.map(toInput));
    return { ok: true, sectionId };
  });
}

export type Removed = { ok: true; unplaced: number } | { ok: false; reason: "not-found" } | { ok: false; reason: "in-use"; bottles: number };

/** Removes a section. While bottles sit in it, only when `confirmed`; they stay in the cellar with no place. */
export function removeSection(db: Db, sectionId: number, confirmed = false): Removed {
  return transaction(db, (tx): Removed => {
    const section = cabinetLayout(tx)
      .flatMap((cabinet) => cabinet.sections)
      .find((one) => one.id === sectionId);
    if (!section) return { ok: false, reason: "not-found" };
    const here = placedIn(tx, new Set(section.rows.map((row) => row.id))).length;
    if (here > 0 && !confirmed) return { ok: false, reason: "in-use", bottles: here };
    deleteCabinetSection(tx, sectionId);
    return { ok: true, unplaced: here };
  });
}

/** Removes a cabinet and its sections. While bottles sit in it, only when `confirmed`. */
export function removeCabinet(db: Db, cabinetId: number, confirmed = false): Removed {
  return transaction(db, (tx): Removed => {
    const cabinet = cabinetLayout(tx).find((one) => one.id === cabinetId);
    if (!cabinet) return { ok: false, reason: "not-found" };
    const rowIds = new Set(cabinet.sections.flatMap((section) => section.rows.map((row) => row.id)));
    const here = placedIn(tx, rowIds).length;
    if (here > 0 && !confirmed) return { ok: false, reason: "in-use", bottles: here };
    deleteCabinet(tx, cabinetId);
    return { ok: true, unplaced: here };
  });
}

/** How many bottles the cabinets hold, and how many are in a place. */
export function cabinetTotals(picture: CabinetPicture): { capacity: number; placed: number } {
  const capacity = picture.cabinets.reduce(
    (sum, cabinet) => sum + cabinet.sections.reduce((inner, section) => inner + section.rows.reduce((r, row) => r + rowCapacity(row), 0), 0),
    0,
  );
  return { capacity, placed: picture.placed.length };
}
