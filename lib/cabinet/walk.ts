import {
  type LayoutRow,
  type LayoutSection,
  type Occupant,
  type Position,
  acrossWord,
  depthWord,
  placeIsFree,
  slotWords,
  sectionPlaces,
} from "./layout";

/**
 * "Walk the rack": guided loading, as plain data. A person picks a rack and a
 * starting row, and the walk names each place in loading order (front,
 * second, third on one side, then the other side, then the next row down)
 * while they photograph the bottle there, say it is the same wine as the last
 * one, or skip on: past this place, to the other side, to another row, or to
 * any place they tap. A place nobody recorded is simply empty; skipping saves
 * nothing. No database and no React here; the screen is
 * `components/WalkTheRack.tsx` and saving is `walk-save.ts`.
 */

/** The most bottles one save of a walk can hold: a whole rack of 120 with room to spare. */
export const MAX_WALK_SAVE = 150;

/** What a person does at a place: a new photo, another bottle of the last wine, or pass it by. */
export type WalkKind = "photo" | "same" | "skip";
/** One step of the walk. "move" goes to a place, "end" to the end of the rack; neither records anything. */
export type WalkStep = WalkKind | "move" | "end";

export type WalkEntry = {
  /** Stable for the life of the walk; the screen keeps each photo's label read under it. */
  key: string;
  kind: WalkStep;
  /** The place it was done at; for "move", the place gone to; for "end", the place left. */
  position: Position;
  /** For "same": the key of the photo whose wine this bottle is. */
  source: string | null;
  /** True once the bottle is in the cellar (or, for a skip or a move, once the bottles before it were saved). */
  saved: boolean;
};

export type Walk = {
  sectionId: number;
  /** The row the walk started at (1 is the top row). */
  startRow: number;
  /** The place it started at, when that is not simply the first free one of the row. */
  start: Position | null;
  /** Every step so far, in order. */
  entries: WalkEntry[];
};

export const newWalk = (sectionId: number, startRow: number, start: Position | null = null): Walk => ({
  sectionId,
  startRow,
  start,
  entries: [],
});

const isBottle = (entry: WalkEntry) => entry.kind === "photo" || entry.kind === "same";

const sameSlot = (a: Position, b: Position) => a.rowId === b.rowId && a.across === b.across && a.depth === b.depth;

/** The bottles of the walk not saved yet, as occupants, so the walk never offers their places twice. */
function pendingOccupants(walk: Walk): Occupant[] {
  return walk.entries
    .filter((entry) => isBottle(entry) && !entry.saved)
    .map((entry, index) => ({ ...entry.position, bottleId: -1 - index, wineId: -1 }));
}

/**
 * Where the walk is now: the next place to fill, or null when the rack has no
 * free place left from here down. Places that already hold a bottle are
 * passed over. A bin stays the answer while it has room and was not skipped.
 */
export function walkStop(section: LayoutSection, walk: Walk, occupants: readonly Occupant[]): Position | null {
  const all = [...occupants, ...pendingOccupants(walk)];
  const rows = new Map(section.rows.map((row) => [row.id, row]));
  const places = sectionPlaces(section);
  const indexOf = (position: Position) => places.findIndex((place) => sameSlot(place, position));
  const last = walk.entries.at(-1);
  let from: number;
  if (last) {
    if (last.kind === "end") return null;
    const lastRow = rows.get(last.position.rowId);
    if (lastRow && lastRow.bin !== null && isBottle(last) && placeIsFree(lastRow, last.position, all)) return last.position;
    const at = indexOf(last.position);
    if (at === -1) return null;
    // A move goes to its place; anything done at a place goes on from it.
    from = last.kind === "move" ? at : at + 1;
  } else {
    from = walk.start ? indexOf(walk.start) : -1;
    if (from === -1) from = places.findIndex((place) => rows.get(place.rowId)!.number === walk.startRow);
    if (from === -1) return null;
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

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * A place on two lines, to be read at a glance: "Left rack · row 1", then the
 * words of its side and depth ("Left side", "second back"). No second line for
 * a row that is one bottle.
 */
export function stopLines(section: LayoutSection, position: Position): { row: string; place: string[] } {
  const row = rowOf(section, position);
  if (!row) return { row: section.name, place: [] };
  const words = slotWords(row, position).split(", ").filter(Boolean);
  return { row: `${section.name} · row ${row.number}`, place: words.map((word, index) => (index === 0 ? capital(word) : word)) };
}

/** The line said when the walk moves: "Moved to left side, second back", with the row when that changed too. */
export function movedWords(section: LayoutSection, from: Position | null, to: Position | null): string | null {
  if (!to || (from && sameSlot(from, to))) return null;
  const row = rowOf(section, to);
  if (!row) return null;
  const parts = [from?.rowId === to.rowId ? null : `row ${row.number}`, slotWords(row, to)].filter(Boolean);
  return `Moved to ${parts.join(", ") || `row ${row.number}`}`;
}

/** Where the walk stands in the rack, for the thin strip: "Row 7 of 21". */
export function walkProgress(section: LayoutSection, stop: Position | null): { row: number; of: number; words: string } {
  const of = section.rows.length;
  const row = stop ? (rowOf(section, stop)?.number ?? of) : of;
  return { row, of, words: stop ? `Row ${row} of ${of}` : "The end of the rack" };
}

/** The photo whose wine "Same wine as the last one" would repeat: the latest bottle walked, whatever was skipped since. */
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

/** The bottles there and the ones walked and not saved yet: every place that is taken. */
const taken = (walk: Walk, occupants: readonly Occupant[]) => [...occupants, ...pendingOccupants(walk)];

/** The first free place of a row, as the walk sees it. Null when the row is full. */
export function freePlaceIn(row: LayoutRow, walk: Walk | null, occupants: readonly Occupant[], fromAcross = 1): Position | null {
  const all = walk ? taken(walk, occupants) : occupants;
  const places = sectionPlaces({ id: 0, name: "", rows: [row] });
  return places.find((place) => (place.across ?? fromAcross) >= fromAcross && placeIsFree(row, place, all)) ?? null;
}

/** Goes to a place without recording anything. Unchanged when the walk is there already or the place is taken. */
export function walkMove(section: LayoutSection, walk: Walk, occupants: readonly Occupant[], to: Position, key: string): Walk {
  const row = rowOf(section, to);
  if (!row || !placeIsFree(row, to, taken(walk, occupants))) return walk;
  const now = walkStop(section, walk, occupants);
  if (now && sameSlot(now, to)) return walk;
  return { ...walk, entries: [...walk.entries, { key, kind: "move", position: to, source: null, saved: false }] };
}

/** Goes to the end of the rack, leaving the rest of its places as they are. */
export function walkEnd(section: LayoutSection, walk: Walk, occupants: readonly Occupant[], key: string): Walk {
  const now = walkStop(section, walk, occupants);
  if (!now) return walk;
  return { ...walk, entries: [...walk.entries, { key, kind: "end", position: now, source: null, saved: false }] };
}

/** Where "Skip to the other side" goes: only from the first side of a row with two, when the other has room. */
export function otherSide(section: LayoutSection, walk: Walk, occupants: readonly Occupant[]): Position | null {
  const now = walkStop(section, walk, occupants);
  const row = now ? rowOf(section, now) : undefined;
  if (!now || !row || row.bin !== null || row.across !== 2 || now.across !== 1) return null;
  return freePlaceIn(row, walk, occupants, 2);
}

/** Where "Skip to the next row" goes: the first row below with room. Null on the last of them. */
export function nextRow(section: LayoutSection, walk: Walk, occupants: readonly Occupant[]): Position | null {
  const now = walkStop(section, walk, occupants);
  const row = now ? rowOf(section, now) : undefined;
  if (!row) return null;
  for (const below of section.rows.filter((one) => one.number > row.number)) {
    const free = freePlaceIn(below, walk, occupants);
    if (free) return free;
  }
  return null;
}

/** How one place looks in the row's picture. "skipped": passed by on this walk; "open": not reached yet. */
export type PlaceLook = "filled" | "current" | "skipped" | "open";

/** The look of a place, with the walk where it is now. */
export function placeLook(section: LayoutSection, walk: Walk, occupants: readonly Occupant[], place: Position): PlaceLook {
  const row = rowOf(section, place);
  if (row && !placeIsFree(row, place, taken(walk, occupants))) return "filled";
  const now = walkStop(section, walk, occupants);
  if (now && sameSlot(now, place)) return "current";
  if (walk.entries.some((entry) => entry.kind === "skip" && sameSlot(entry.position, place))) return "skipped";
  const places = sectionPlaces(section);
  const index = (one: Position) => places.findIndex((other) => sameSlot(other, one));
  return now && now.rowId === place.rowId && index(place) < index(now) ? "skipped" : "open";
}

/** How many bottles a row holds, the walked and not yet saved ones included. */
export const heldIn = (row: LayoutRow, walk: Walk | null, occupants: readonly Occupant[]): number =>
  (walk ? taken(walk, occupants) : occupants).filter((one) => one.rowId === row.id).length;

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

/** "Back one": undoes the last step, a skip or a move as much as a bottle, unless it is already saved. */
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

/** The bottles walked and not saved yet (photos and repeats, not skips). */
export const unsavedBottles = (walk: Walk): WalkEntry[] => unsaved(walk).filter(isBottle);

/**
 * The row just finished, when the walk has moved past it (or reached the end
 * of the rack) with bottles in it still to check: that is when the screen
 * offers the confirm pass. Null otherwise.
 */
export function finishedRow(section: LayoutSection, walk: Walk, stop: Position | null): LayoutRow | null {
  // The row of the last bottle walked: skips and moves since then are not bottles to check.
  const last = unsavedBottles(walk).at(-1);
  if (!last || (stop && stop.rowId === last.position.rowId)) return null;
  return rowOf(section, last.position) ?? null;
}

/** Marks every place walked so far as saved (after the confirm pass has put the bottles in the cellar). */
export const markSaved = (walk: Walk): Walk => ({
  ...walk,
  entries: walk.entries.map((entry) => (entry.saved ? entry : { ...entry, saved: true })),
});

const STEPS: readonly WalkStep[] = ["photo", "same", "skip", "move", "end"];

/**
 * A kept walk read back (from the phone's storage), or null when it is not
 * one. Only the shape is checked here; the screen drops it when its rack is
 * gone.
 */
export function parseWalk(value: unknown): Walk | null {
  if (typeof value !== "object" || value === null) return null;
  const { sectionId, startRow, start, entries } = value as Record<string, unknown>;
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1;
  const slotPart = (n: unknown) => n === null || whole(n);
  if (!whole(sectionId) || !whole(startRow) || !Array.isArray(entries)) return null;
  const place = (at: unknown): Position | null => {
    if (typeof at !== "object" || at === null) return null;
    const { rowId, across, depth } = at as Record<string, unknown>;
    if (!whole(rowId) || !slotPart(across) || !slotPart(depth)) return null;
    return { rowId, across: across as number | null, depth: depth as number | null };
  };
  const kept: WalkEntry[] = [];
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null) return null;
    const { key, kind: said, position: at, source, saved } = entry as Record<string, unknown>;
    // A walk kept before CW-84 says "empty" for a place that was passed by.
    const kind = STEPS.find((step) => step === (said === "empty" ? "skip" : said));
    const position = place(at);
    if (typeof key !== "string" || !kind || !position) return null;
    kept.push({
      key,
      kind,
      position,
      source: typeof source === "string" ? source : null,
      saved: saved === true,
    });
  }
  return { sectionId, startRow, start: place(start), entries: kept };
}
