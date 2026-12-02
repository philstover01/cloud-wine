import type { DrinkingWindow } from "./status";

/**
 * A person's own dates. Any of the three dates of a drinking window can be set
 * by hand; a date set by hand stands in for the researched one, is marked as
 * the person's own, and stays through every later research run until it is
 * cleared. The research itself is never changed.
 *
 * This file has no database in it, so screens can import it; storing the dates
 * is `override.ts`.
 */

/** The three dates of a window, in the order they should fall. */
export const WINDOW_DATES = ["readyFrom", "peak", "drinkBy"] as const;
export type WindowDate = (typeof WINDOW_DATES)[number];

export const OLDEST_WINDOW_YEAR = 1800;
export const LATEST_WINDOW_YEAR = 2200;

/** A person's own dates: null where they have left the date to the research. */
export type OwnDates = Record<WindowDate, number | null>;
export const NO_OWN_DATES: OwnDates = { readyFrom: null, peak: null, drinkBy: null };

/** What to change: a year sets the person's own date, null clears it, a missing key leaves it be. */
export type OwnDateChanges = Partial<Record<WindowDate, number | null>>;
export type OwnDateErrors = Partial<Record<WindowDate, string>>;

export type WindowInForce = {
  /** The dates that count: the person's own where they set one, the research's otherwise. */
  window: DrinkingWindow;
  /** Which of those dates are the person's own. */
  own: Record<WindowDate, boolean>;
};

/** Lays a person's own dates over the researched window. Either may be missing. */
export function windowInForce(researched: DrinkingWindow | null, own: OwnDates | null): WindowInForce {
  const window = { readyFrom: null, peak: null, drinkBy: null } as DrinkingWindow;
  const mine = { readyFrom: false, peak: false, drinkBy: false };
  for (const date of WINDOW_DATES) {
    const set = own?.[date] ?? null;
    window[date] = set ?? researched?.[date] ?? null;
    mine[date] = set !== null;
  }
  return { window, own: mine };
}

export type ParsedOwnDateChanges = { ok: true; changes: OwnDateChanges } | { ok: false; errors: OwnDateErrors };

/** Checks the body of a request to set or clear dates: `{ "drinkBy": 2040, "peak": null }`. */
export function parseOwnDateChanges(input: unknown): ParsedOwnDateChanges {
  const raw = (typeof input === "object" && input !== null && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const changes: OwnDateChanges = {};
  const errors: OwnDateErrors = {};
  for (const date of WINDOW_DATES) {
    const value = raw[date];
    if (value === undefined) continue;
    if (value === null) changes[date] = null;
    else if (typeof value !== "number" || !Number.isInteger(value)) errors[date] = "Give a year, like 2031.";
    else if (value < OLDEST_WINDOW_YEAR || value > LATEST_WINDOW_YEAR) {
      errors[date] = `The year should be between ${OLDEST_WINDOW_YEAR} and ${LATEST_WINDOW_YEAR}.`;
    } else changes[date] = value;
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, changes };
}

const NAMES: Record<WindowDate, string> = {
  readyFrom: "the ready-from year",
  peak: "the peak year",
  drinkBy: "the drink-by year",
};

/**
 * A date being set must not fall on the wrong side of the other dates in
 * force. Only dates set in this change are checked: clearing a date is always
 * allowed, and research that later disagrees with a person's date does not
 * make that date wrong.
 */
export function checkOrder(window: DrinkingWindow, changes: OwnDateChanges): OwnDateErrors {
  const errors: OwnDateErrors = {};
  const setNow = (date: WindowDate) => typeof changes[date] === "number";
  for (let i = 0; i < WINDOW_DATES.length; i++) {
    for (let j = i + 1; j < WINDOW_DATES.length; j++) {
      const [earlier, later] = [WINDOW_DATES[i], WINDOW_DATES[j]];
      const [from, to] = [window[earlier], window[later]];
      if (from === null || to === null || from <= to) continue;
      if (setNow(earlier)) errors[earlier] ??= `That is after ${NAMES[later]}, ${to}.`;
      else if (setNow(later)) errors[later] ??= `That is before ${NAMES[earlier]}, ${from}.`;
    }
  }
  return errors;
}
