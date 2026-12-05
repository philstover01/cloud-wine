import { type DrinkStatus } from "@/lib/ai/types";

/**
 * Where bottles sit, as plain data: the shape of a cabinet, the words for a
 * place, the order a rack is loaded in, and which slot comes next. No
 * database in this file, so screens can import it; reading and saving is
 * `places.ts`.
 *
 * Positions are numbered the same way everywhere: sections (racks) left to
 * right, rows from the top down starting at 1, slots across from the left as
 * you face the rack (with two across they are the left and right sides of the
 * center post), and depth from the front starting at 1.
 */

/** How one row is built: `across` by `depth` slots, or a bin holding up to `bin` bottles. */
export type RowShape = { across: number; depth: number; bin: number | null };

export type LayoutRow = RowShape & { id: number; number: number };
export type LayoutSection = { id: number; name: string; rows: LayoutRow[] };
export type LayoutCabinet = { id: number; name: string; sections: LayoutSection[] };

/** A place in a row: a slot, or the row's bin (across and depth null). */
export type Slot = { across: number | null; depth: number | null };
export type Position = Slot & { rowId: number };

export const LIMITS = { rows: 60, across: 12, depth: 6, bin: 200, name: 40 } as const;

/** How many bottles a row holds. */
export const rowCapacity = (row: RowShape): number => row.bin ?? row.across * row.depth;

/** A section's or cabinet's capacity. */
export const sectionCapacity = (section: { rows: RowShape[] }): number =>
  section.rows.reduce((sum, row) => sum + rowCapacity(row), 0);

/**
 * Every slot of a row in the order a person loads or empties it: front to
 * back on the leftmost side, then the next side. A bin has no slots.
 */
export function rowSlots(row: RowShape): { across: number; depth: number }[] {
  if (row.bin !== null) return [];
  const slots: { across: number; depth: number }[] = [];
  for (let across = 1; across <= row.across; across += 1) {
    for (let depth = 1; depth <= row.depth; depth += 1) slots.push({ across, depth });
  }
  return slots;
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/** "left side", "middle", "slot 4"; null when the row is one slot across. */
export function acrossWord(across: number, of: number): string | null {
  if (of <= 1) return null;
  if (of === 2) return across === 1 ? "left side" : "right side";
  if (of === 3) return ["left", "middle", "right"][across - 1] ?? `slot ${across}`;
  return `slot ${across}`;
}

/** "front", "second back", "third back"; null when the row is one bottle deep. */
export function depthWord(depth: number, of: number): string | null {
  if (of <= 1) return null;
  if (depth === 1) return "front";
  return `${ORDINALS[depth - 1] ?? `number ${depth}`} back`;
}

/** The words for a slot within its row: "left side, second back", "bin", or "" for a one-slot row. */
export function slotWords(row: RowShape, slot: Slot): string {
  if (row.bin !== null || slot.across === null || slot.depth === null) return "bin";
  return [acrossWord(slot.across, row.across), depthWord(slot.depth, row.depth)].filter(Boolean).join(", ");
}

/**
 * A place in plain words: "Middle rack, row 7, left side, second back". The
 * cabinet is named first only when the household has more than one.
 */
export function placeAddress(
  where: { cabinet?: string | null; section: string; row: RowShape & { number: number } },
  slot: Slot,
): string {
  const words = slotWords(where.row, slot);
  const parts = [where.section, `row ${where.row.number}`, words].filter(Boolean);
  const text = parts.join(", ");
  return where.cabinet ? `${where.cabinet} · ${text}` : text;
}

/** A row of slots or a bin row, in words for the setup screen: "6 bottles (2 sides, 3 deep)", "Bin of 12". */
export function shapeWords(row: RowShape): string {
  if (row.bin !== null) return `Bin of ${row.bin}`;
  const capacity = rowCapacity(row);
  const bottles = capacity === 1 ? "1 bottle" : `${capacity} bottles`;
  if (row.across === 1 && row.depth === 1) return bottles;
  const across = row.across === 2 ? "2 sides" : `${row.across} across`;
  const parts = [row.across > 1 ? across : null, row.depth > 1 ? `${row.depth} deep` : null].filter(Boolean);
  return `${bottles} (${parts.join(", ")})`;
}

export const sameShape = (a: RowShape, b: RowShape): boolean =>
  a.across === b.across && a.depth === b.depth && a.bin === b.bin;

/**
 * A section's rows from a count, the shape most rows have, and the rows that
 * differ: "21 rows of 6, with rows 20 and 21 holding 3" is
 * `buildRows(21, six, new Map([[20, three], [21, three]]))`.
 */
export function buildRows(count: number, usual: RowShape, different: ReadonlyMap<number, RowShape> = new Map()): RowShape[] {
  return Array.from({ length: count }, (_, index) => different.get(index + 1) ?? usual);
}

/** The shape most rows of a section share (the first one on a tie), and the rows that differ from it. */
export function describeRows(rows: readonly RowShape[]): { usual: RowShape; different: Map<number, RowShape> } {
  const counts: { shape: RowShape; count: number }[] = [];
  for (const row of rows) {
    const seen = counts.find((one) => sameShape(one.shape, row));
    if (seen) seen.count += 1;
    else counts.push({ shape: { across: row.across, depth: row.depth, bin: row.bin }, count: 1 });
  }
  const usual = counts.reduce<{ shape: RowShape; count: number } | null>(
    (best, one) => (!best || one.count > best.count ? one : best),
    null,
  )?.shape ?? { across: 1, depth: 1, bin: null };
  const different = new Map<number, RowShape>();
  rows.forEach((row, index) => {
    if (!sameShape(row, usual)) different.set(index + 1, { across: row.across, depth: row.depth, bin: row.bin });
  });
  return { usual, different };
}

/** True when a slot is one the row has. A bin takes only the bin (no slot). */
export function slotFits(row: RowShape, slot: Slot): boolean {
  if (row.bin !== null) return slot.across === null && slot.depth === null;
  return (
    Number.isInteger(slot.across) &&
    Number.isInteger(slot.depth) &&
    slot.across! >= 1 &&
    slot.across! <= row.across &&
    slot.depth! >= 1 &&
    slot.depth! <= row.depth
  );
}

/** A bottle in a place, as far as this file needs to know. */
export type Occupant = Position & { bottleId: number; wineId: number };

/** A bottle in its place, with what the cabinet view shows about it. */
export type PlacedBottle = Occupant & {
  /** "Domaine Lambert Les Pierres 2019". */
  wine: string;
  status: DrinkStatus | null;
  /** "Middle rack, row 7, left side, second back". */
  address: string;
};

/** The cabinets and every bottle in a place: what the cabinet screens are drawn from. */
export type CabinetPicture = { cabinets: LayoutCabinet[]; placed: PlacedBottle[] };

const slotKey = (position: Position) => `${position.rowId}:${position.across ?? "bin"}:${position.depth ?? "bin"}`;

/**
 * Whether a bottle can go in a place: the slot is free (or it is this bottle's
 * already), or the bin has room. No slot ever holds two bottles.
 */
export function placeIsFree(row: LayoutRow, slot: Slot, occupants: readonly Occupant[], bottleId?: number): boolean {
  if (!slotFits(row, slot)) return false;
  const others = occupants.filter((one) => one.rowId === row.id && one.bottleId !== bottleId);
  if (row.bin !== null) return others.length < row.bin;
  return !others.some((one) => one.across === slot.across && one.depth === slot.depth);
}

/** Every place in a section in loading order: rows from the top, each row's slots front to back, side by side. */
export function sectionPlaces(section: LayoutSection): Position[] {
  return section.rows.flatMap((row): Position[] =>
    row.bin !== null ? [{ rowId: row.id, across: null, depth: null }] : rowSlots(row).map((slot) => ({ rowId: row.id, ...slot })),
  );
}

/**
 * "Same shelf, next slot": the first free place after `after` in loading
 * order, in the same section, moving on to the rows below. A bin stays the
 * answer while it has room. Null when the section is full from there on.
 */
export function nextFreePlace(section: LayoutSection, after: Position, occupants: readonly Occupant[]): Position | null {
  const places = sectionPlaces(section);
  const rowOf = new Map(section.rows.map((row) => [row.id, row]));
  const start = places.findIndex((place) => slotKey(place) === slotKey(after));
  if (start === -1) return null;
  const afterRow = rowOf.get(after.rowId);
  // A bin with room left takes the next bottle too.
  if (afterRow && afterRow.bin !== null && placeIsFree(afterRow, after, occupants)) return after;
  for (const place of places.slice(start + 1)) {
    if (placeIsFree(rowOf.get(place.rowId)!, place, occupants)) return place;
  }
  return null;
}

/**
 * Where a bottle of a wine should go in a row by default. When the row
 * already holds the wine, "behind the others": the first free slot behind the
 * wine on a side it is on. Otherwise the first free slot in loading order.
 * Null when the row has no room.
 */
export function suggestedSlot(row: LayoutRow, occupants: readonly Occupant[], wineId: number | null): { slot: Slot; behind: boolean } | null {
  const here = occupants.filter((one) => one.rowId === row.id);
  if (row.bin !== null) return here.length < row.bin ? { slot: { across: null, depth: null }, behind: false } : null;
  const taken = new Set(here.map((one) => `${one.across}:${one.depth}`));
  if (wineId !== null) {
    for (let across = 1; across <= row.across; across += 1) {
      const deepest = Math.max(0, ...here.filter((one) => one.across === across && one.wineId === wineId).map((one) => one.depth ?? 0));
      if (deepest === 0) continue;
      for (let depth = deepest + 1; depth <= row.depth; depth += 1) {
        if (!taken.has(`${across}:${depth}`)) return { slot: { across, depth }, behind: true };
      }
    }
  }
  const free = rowSlots(row).find((slot) => !taken.has(`${slot.across}:${slot.depth}`));
  return free ? { slot: free, behind: false } : null;
}

/** Why a run of bottles stopped short: the next place holds another bottle, the row has no more places, or the bin is full. */
export type RunStop = "taken" | "row-end" | "full";

/**
 * Several bottles from one place on: consecutive places in a row in loading
 * order (front, second, third on one side, then the next side), starting at
 * `start`. Stops at the first place that holds another bottle, or at the end
 * of the row, so the rest can be placed by hand; a bin takes as many as it
 * has room for. `moving` are the bottles being placed, whose own places do
 * not count as taken. An empty run with a stop means not even `start` is free.
 */
export function runOfPlaces(
  row: LayoutRow,
  start: Slot,
  count: number,
  occupants: readonly Occupant[],
  moving: readonly number[] = [],
): { places: Position[]; stopped: RunStop | null } {
  const others = occupants.filter((one) => one.rowId === row.id && !moving.includes(one.bottleId));
  if (row.bin !== null) {
    const room = Math.max(0, row.bin - others.length);
    const n = Math.min(count, room);
    return {
      places: Array.from({ length: n }, () => ({ rowId: row.id, across: null, depth: null })),
      stopped: n < count ? "full" : null,
    };
  }
  const slots = rowSlots(row);
  const from = slots.findIndex((slot) => slot.across === start.across && slot.depth === start.depth);
  if (from === -1) return { places: [], stopped: "row-end" };
  const taken = new Set(others.map((one) => `${one.across}:${one.depth}`));
  const places: Position[] = [];
  for (const slot of slots.slice(from)) {
    if (places.length === count) break;
    if (taken.has(`${slot.across}:${slot.depth}`)) return { places, stopped: "taken" };
    places.push({ rowId: row.id, ...slot });
  }
  return { places, stopped: places.length < count ? "row-end" : null };
}

/**
 * What a person reads when a run of bottles stopped short: "2 placed. The
 * next place in row 7 holds another bottle, so place the last one by hand."
 */
export function runStopWords(placed: number, left: number, stopped: RunStop, rowNumber: number): string {
  const rest = left === 1 ? "the last one" : `the other ${left}`;
  const why =
    stopped === "taken"
      ? `the next place in row ${rowNumber} holds another bottle`
      : stopped === "full"
        ? `the bin in row ${rowNumber} is full`
        : `row ${rowNumber} has no more places from there`;
  const lead = placed === 0 ? "None placed" : placed === 1 ? "1 placed" : `${placed} placed`;
  return `${lead}: ${why}, so place ${rest} by hand.`;
}

/** The bottles in front of a slot on the same side, front first. Empty for a bin or a front slot. */
export function inFrontOf<T extends Occupant>(position: Position, occupants: readonly T[]): T[] {
  if (position.across === null || position.depth === null) return [];
  return occupants
    .filter((one) => one.rowId === position.rowId && one.across === position.across && (one.depth ?? 0) < position.depth!)
    .sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0));
}

/** Most urgent first, as the cellar list orders statuses; no window yet comes last. */
const URGENCY: readonly (DrinkStatus | null)[] = ["past", "drink_up", "peak", "ready", "hold", null];

/** The most urgent status among the bottles of a row, which is how the row is tinted. Null for none known. */
export function mostUrgent(statuses: readonly (DrinkStatus | null)[]): DrinkStatus | null {
  let best: DrinkStatus | null = null;
  for (const status of statuses) {
    if (status !== null && (best === null || URGENCY.indexOf(status) < URGENCY.indexOf(best))) best = status;
  }
  return best;
}

/**
 * How soon a hand reaches a bottle of a wine: one at the front of a row (or in
 * a bin) first, then one with no place noted, then ones further back. Lower
 * is sooner. `spot` is undefined for a bottle with no place.
 */
export function reachRank(spot: { depth: number | null } | undefined): number {
  if (!spot) return 1.5;
  return spot.depth === null || spot.depth <= 1 ? 1 : spot.depth;
}

/** The order to reach for bottles of one wine: front slots first, then the rest; ties by bottle. */
export function reachOrder<T extends { bottleId: number; depth: number | null }>(placed: readonly T[]): T[] {
  return [...placed].sort((a, b) => (a.depth ?? 1) - (b.depth ?? 1) || a.bottleId - b.bottleId);
}

/** A ready-made section to start from, for the setup screen. */
export type SectionExample = { label: string; name: string; rows: RowShape[] };

const PEG_ROW: RowShape = { across: 2, depth: 3, bin: null };
const SHORT_PEG_ROW: RowShape = { across: 1, depth: 3, bin: null };

/** Starting points on the setup screen. Everything can be changed after. */
export const SECTION_EXAMPLES: readonly SectionExample[] = [
  {
    label: "Peg rack: 21 rows, 19 of 6 and 2 of 3",
    name: "Rack",
    rows: buildRows(21, PEG_ROW, new Map([[20, SHORT_PEG_ROW], [21, SHORT_PEG_ROW]])),
  },
  { label: "Shelf grid: 6 rows of 8", name: "Shelf", rows: buildRows(6, { across: 8, depth: 1, bin: null }) },
  { label: "One bin of 12", name: "Bin", rows: [{ across: 1, depth: 1, bin: 12 }] },
];
