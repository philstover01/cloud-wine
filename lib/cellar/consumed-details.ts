/**
 * Checks what a person says about a bottle they drank (the day, a rating, a
 * note) before anything is saved. Shared by the form and the route behind it.
 * No Node imports here.
 */

/** The longest note kept with a bottle. */
export const MAX_NOTE_LENGTH = 2000;
/** The earliest year a bottle can be said to have been drunk. */
export const EARLIEST_YEAR = 1900;

export type ConsumedChanges = {
  /** The day the bottle was drunk, as a calendar date: "2026-12-02". */
  drunkOn?: string;
  /** 1 to 5; null takes the rating away. */
  rating?: number | null;
  /** Null takes the note away. */
  note?: string | null;
};

export type ConsumedErrors = Partial<Record<keyof ConsumedChanges, string>>;

export type ParsedConsumedChanges = { ok: true; changes: ConsumedChanges } | { ok: false; errors: ConsumedErrors };

const two = (n: number) => String(n).padStart(2, "0");

/** The calendar day of a moment where the app runs: "2026-12-02". */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Midday on a calendar day where the app runs, or null when the text is not a real day. */
export function middayOf(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [year, month, dayOfMonth] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, dayOfMonth, 12);
  // 2026-02-31 would roll over into March.
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === dayOfMonth ? date : null;
}

/**
 * Reads `{ drunkOn, rating, note }`, each optional: a key that is missing
 * changes nothing. A phone a time zone ahead of the server may already be on
 * tomorrow, so a day is only refused when it is later than that.
 */
export function parseConsumedChanges(input: unknown, today: Date = new Date()): ParsedConsumedChanges {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, errors: {} };
  }
  const { drunkOn, rating, note } = input as Record<string, unknown>;
  const changes: ConsumedChanges = {};
  const errors: ConsumedErrors = {};

  if (drunkOn !== undefined) {
    const day = typeof drunkOn === "string" ? middayOf(drunkOn.trim()) : null;
    const latest = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 23, 59, 59);
    if (!day) errors.drunkOn = "Give the day it was opened.";
    else if (day > latest) errors.drunkOn = "That day has not come yet.";
    else if (day.getFullYear() < EARLIEST_YEAR) errors.drunkOn = `Keep this to ${EARLIEST_YEAR} or later.`;
    else changes.drunkOn = dayKey(day);
  }

  if (rating !== undefined) {
    if (rating === null || rating === "") changes.rating = null;
    else if (typeof rating === "number" && Number.isInteger(rating) && rating >= 1 && rating <= 5) changes.rating = rating;
    else errors.rating = "Give a rating from 1 to 5.";
  }

  if (note !== undefined) {
    if (note === null) changes.note = null;
    else if (typeof note !== "string") errors.note = "Write the note as text.";
    else if (note.trim().length > MAX_NOTE_LENGTH) errors.note = `Keep the note to ${MAX_NOTE_LENGTH} characters or fewer.`;
    else changes.note = note.trim() || null;
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, changes };
}
