import {
  type LayoutRow,
  type LayoutSection,
  type Occupant,
  type Position,
  acrossWord,
  depthWord,
  placeIsFree,
  sectionPlaces,
} from "./layout";

/**
 * "Walk the rack": guided loading, as plain data. A person picks a rack and a
 * starting row, and the walk names each place in loading order (front,
 * second, third on one side, then the other side, then the next row down)
 * while they photograph the bottle there, say it is the same wine as the last
 * one, or say the place is empty. No database and no React here; the screen
 * is `components/WalkTheRack.tsx` and saving is `walk-save.ts`.
 */

/** The most bottles one save of a walk can hold: a whole rack of 120 with room to spare. */
export const MAX_WALK_SAVE = 150;

/** What was done at one place: a new photo, another bottle of the last wine, or nothing there. */
export type WalkKind = "photo" | "same" | "empty";

export type WalkEntry = {
  /** Stable for the life of the walk; the screen keeps each photo's label read under it. */
  key: string;
  kind: WalkKind;
  position: Position;
  /** For "same": the key of the photo whose wine this bottle is. */
  source: string | null;
  /** True once the bottle is in the cellar (or, for "empty", once its row was saved). */
  saved: boolean;
};

export type Walk = {
  sectionId: number;
  /** The row the walk started at (1 is the top row). */
  startRow: number;
  /** Every place handled so far, in order. */
  entries: WalkEntry[];
};

export const newWalk = (sectionId: number, startRow: number): Walk => ({ sectionId, startRow, entries: [] });

const sameSlot = (a: Position, b: Position) => a.rowId === b.rowId && a.across === b.across && a.depth === b.depth;

/** The bottles of the walk not saved yet, as occupants, so the walk never offers their places twice. */
function pendingOccupants(walk: Walk): Occupant[] {
  return walk.entries
    .filter((entry) => entry.kind !== "empty" && !entry.saved)
    .map((entry, index) => ({ ...entry.position, bottleId: -1 - index, wineId: -1 }));
}

/**
 * Where the walk is now: the next place to fill, or null when the rack has no
 * free place left from the starting row down. Places that already hold a
 * bottle are passed over. A bin stays the answer while it has room and was
 * not said to be empty.
 */
export function walkStop(section: LayoutSection, walk: Walk, occupants: readonly Occupant[]): Position | null {
  const all = [...occupants, ...pendingOccupants(walk)];
  const rows = new Map(section.rows.map((row) => [row.id, row]));
  const startRow = section.rows.find((row) => row.number === walk.startRow);
  if (!startRow) return null;
  const places = sectionPlaces(section).filter((place) => rows.get(place.rowId)!.number >= walk.startRow);
  const last = walk.entries.at(-1);
  let from = 0;
  if (last) {
    const lastRow = rows.get(last.position.rowId);
    if (lastRow && lastRow.bin !== null && last.kind !== "empty" && placeIsFree(lastRow, last.position, all)) return last.position;
    from = places.findIndex((place) => sameSlot(place, last.position)) + 1;
    if (from === 0) return null;
  }
  for (const place of places.slice(from)) {
    if (placeIsFree(rows.get(place.rowId)!, place, all)) return place;
  }
  return null;
}

/** The row a place is in. */
export const rowOf = (section: LayoutSection, position: Position): LayoutRow | undefined =>
  section.rows.find((row) => row.id === position.rowId);

/** A place in large type: "Left rack · row 1 · left side · front", or "Bin rack · row 3 · bin". */
export function stopWords(section: LayoutSection, position: Position): string {
  const row = rowOf(section, position);
  if (!row) return section.name;
  const parts = [section.name, `row ${row.number}`];
  if (row.bin !== null || position.across === null || position.depth === null) parts.push("bin");
  else {
    const across = acrossWord(position.across, row.across);
    const depth = depthWord(position.depth, row.depth);
    if (across) parts.push(across);
    if (depth) parts.push(depth);
  }
  return parts.join(" · ");
}

/** Where the walk stands in the rack, for the thin strip: "Row 7 of 21". */
export function walkProgress(section: LayoutSection, stop: Position | null): { row: number; of: number; words: string } {
  const of = section.rows.length;
  const row = stop ? (rowOf(section, stop)?.number ?? of) : of;
  return { row, of, words: stop ? `Row ${row} of ${of}` : "The end of the rack" };
}

/** The photo whose wine "Same wine as the last one" would repeat: the latest bottle walked, not an empty place. */
export function lastWine(walk: Walk): string | null {
  for (const entry of [...walk.entries].reverse()) {
    if (entry.kind === "photo") return entry.key;
    if (entry.kind === "same") return entry.source;
  }
  return null;
}

/** Records what was done at the place the walk is at. Unchanged when the walk has nowhere left to go. */
export function walkRecord(
  section: LayoutSection,
  walk: Walk,
  occupants: readonly Occupant[],
  kind: WalkKind,
  key: string,
): Walk {
  const position = walkStop(section, walk, occupants);
  if (!position) return walk;
  const source = kind === "same" ? lastWine(walk) : null;
  if (kind === "same" && source === null) return walk;
  return { ...walk, entries: [...walk.entries, { key, kind, position, source, saved: false }] };
}

/**
 * Several bottles of one wine at once: records `count` places from where the
 * walk is, in walk order. A photo is the first of them and the others are
 * "Same wine" as it; for "same" every one repeats the last wine. Stops at the
 * end of the row the walk is in, so the rest are walked on the next row by
 * hand; `recorded` says how many went in. `key` makes each entry's key.
 */
export function walkRecordCount(
  section: LayoutSection,
  walk: Walk,
  occupants: readonly Occupant[],
  kind: "photo" | "same",
  count: number,
  key: () => string,
): { walk: Walk; recorded: number; rowEnded: boolean } {
  const first = walkStop(section, walk, occupants);
  if (!first) return { walk, recorded: 0, rowEnded: false };
  let next = walk;
  let recorded = 0;
  while (recorded < count) {
    const stop = walkStop(section, next, occupants);
    if (!stop || stop.rowId !== first.rowId) break;
    const after = walkRecord(section, next, occupants, recorded === 0 ? kind : "same", key());
    if (after === next) break;
    next = after;
    recorded += 1;
  }
  return { walk: next, recorded, rowEnded: recorded < count };
}

/** "Back one": undoes the last place, unless it is already saved. */
export function walkBack(walk: Walk): Walk {
  const last = walk.entries.at(-1);
  if (!last || last.saved) return walk;
  return { ...walk, entries: walk.entries.slice(0, -1) };
}

/**
 * Drops a photo from the walk, with every bottle that was "Same wine" as it:
 * without the photo there is nothing to say what they are. Their places are
 * free again. A photo that is already saved stays.
 */
export function walkRemove(walk: Walk, key: string): Walk {
  const gone = walk.entries.some((entry) => entry.key === key && entry.kind === "photo" && !entry.saved);
  if (!gone) return walk;
  return { ...walk, entries: walk.entries.filter((entry) => entry.key !== key && entry.source !== key) };
}

export const canGoBack = (walk: Walk): boolean => {
  const last = walk.entries.at(-1);
  return Boolean(last && !last.saved);
};

/** The places walked and not saved yet, in order. */
export const unsaved = (walk: Walk): WalkEntry[] => walk.entries.filter((entry) => !entry.saved);

/** The bottles walked and not saved yet (photos and repeats, not empty places). */
export const unsavedBottles = (walk: Walk): WalkEntry[] => unsaved(walk).filter((entry) => entry.kind !== "empty");

/**
 * The row just finished, when the walk has moved past it (or reached the end
 * of the rack) with bottles in it still to check: that is when the screen
 * offers the confirm pass. Null otherwise.
 */
export function finishedRow(section: LayoutSection, walk: Walk, stop: Position | null): LayoutRow | null {
  const last = walk.entries.at(-1);
  if (!last || last.saved) return null;
  if (stop && stop.rowId === last.position.rowId) return null;
  const row = rowOf(section, last.position);
  if (!row) return null;
  return unsavedBottles(walk).some((entry) => entry.position.rowId === row.id) ? row : null;
}

/** Marks every place walked so far as saved (after the confirm pass has put the bottles in the cellar). */
export const markSaved = (walk: Walk): Walk => ({
  ...walk,
  entries: walk.entries.map((entry) => (entry.saved ? entry : { ...entry, saved: true })),
});

/**
 * A kept walk read back (from the phone's storage), or null when it is not
 * one. Only the shape is checked here; the screen drops it when its rack is
 * gone.
 */
export function parseWalk(value: unknown): Walk | null {
  if (typeof value !== "object" || value === null) return null;
  const { sectionId, startRow, entries } = value as Record<string, unknown>;
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1;
  const slotPart = (n: unknown) => n === null || whole(n);
  if (!whole(sectionId) || !whole(startRow) || !Array.isArray(entries)) return null;
  const kept: WalkEntry[] = [];
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null) return null;
    const { key, kind, position, source, saved } = entry as Record<string, unknown>;
    if (typeof key !== "string" || (kind !== "photo" && kind !== "same" && kind !== "empty")) return null;
    if (typeof position !== "object" || position === null) return null;
    const { rowId, across, depth } = position as Record<string, unknown>;
    if (!whole(rowId) || !slotPart(across) || !slotPart(depth)) return null;
    kept.push({
      key,
      kind,
      position: { rowId, across: across as number | null, depth: depth as number | null },
      source: typeof source === "string" ? source : null,
      saved: saved === true,
    });
  }
  return { sectionId, startRow, entries: kept };
}
