import { EARLIEST_YEAR, MAX_NOTE_LENGTH, dayKey, middayOf } from "@/lib/cellar/consumed-details";

/**
 * Checks what a person says about an event (its name, its day, a note and the
 * bottles opened) before anything is saved. Shared by the form and the routes
 * behind it. No database and no Node imports here.
 */

/** The longest name an event can have. */
export const MAX_EVENT_NAME_LENGTH = 100;
/** The most bottles one event can hold, and the most of one wine opened at once. */
export const MAX_EVENT_BOTTLES = 200;

/** Bottles of one wine taken from the cellar for the event. */
export type OpenedFromCellar = { wineId: number; bottles: number };

export type EventDetails = {
  name: string;
  /** The day of the event, as a calendar date: "2026-11-26". */
  date: string;
  note: string | null;
  /** Bottles already marked as drunk that were opened at the event. */
  bottleIds: number[];
  /** Bottles still in the cellar that were opened at the event; saving marks them as drunk on its day. */
  open: OpenedFromCellar[];
};

export type EventErrors = Partial<Record<"name" | "date" | "note" | "bottles", string>>;

export type ParsedEventDetails = { ok: true; details: EventDetails } | { ok: false; errors: EventErrors };

const isId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/**
 * Reads `{ name, date, note, bottleIds, open }`. The name and the day are
 * needed; the rest may be left out. An event is something that has happened,
 * so its day cannot be in the future (a phone a time zone ahead of the server
 * may already be on tomorrow, so only later than that is refused).
 */
export function parseEventDetails(input: unknown, today: Date = new Date()): ParsedEventDetails {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false, errors: {} };
  const { name, date, note, bottleIds, open } = input as Record<string, unknown>;
  const errors: EventErrors = {};
  const details: EventDetails = { name: "", date: "", note: null, bottleIds: [], open: [] };

  if (typeof name !== "string" || name.trim() === "") errors.name = "Give the event a name.";
  else if (name.trim().length > MAX_EVENT_NAME_LENGTH) errors.name = `Keep the name to ${MAX_EVENT_NAME_LENGTH} characters or fewer.`;
  else details.name = name.trim();

  const day = typeof date === "string" ? middayOf(date.trim()) : null;
  const latest = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 23, 59, 59);
  if (!day) errors.date = "Give the day of the event.";
  else if (day > latest) errors.date = "That day has not come yet.";
  else if (day.getFullYear() < EARLIEST_YEAR) errors.date = `Keep this to ${EARLIEST_YEAR} or later.`;
  else details.date = dayKey(day);

  if (note !== undefined && note !== null) {
    if (typeof note !== "string") errors.note = "Write the note as text.";
    else if (note.trim().length > MAX_NOTE_LENGTH) errors.note = `Keep the note to ${MAX_NOTE_LENGTH} characters or fewer.`;
    else details.note = note.trim() || null;
  }

  const WHICH = "Say which bottles were opened.";
  if (bottleIds !== undefined && bottleIds !== null) {
    if (!Array.isArray(bottleIds) || !bottleIds.every(isId)) errors.bottles = WHICH;
    else details.bottleIds = [...new Set(bottleIds)];
  }
  if (open !== undefined && open !== null && !errors.bottles) {
    const counts = new Map<number, number>();
    const fine =
      Array.isArray(open) &&
      open.every((item: unknown) => {
        if (typeof item !== "object" || item === null) return false;
        const { wineId, bottles } = item as Record<string, unknown>;
        if (!isId(wineId) || !isId(bottles)) return false;
        counts.set(wineId, (counts.get(wineId) ?? 0) + bottles);
        return true;
      });
    if (!fine) errors.bottles = WHICH;
    else details.open = [...counts].map(([wineId, bottles]) => ({ wineId, bottles }));
  }
  if (!errors.bottles) {
    const total = details.bottleIds.length + details.open.reduce((sum, item) => sum + item.bottles, 0);
    if (total > MAX_EVENT_BOTTLES) errors.bottles = `Keep an event to ${MAX_EVENT_BOTTLES} bottles or fewer.`;
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, details };
}
