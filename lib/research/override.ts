import { type Clock, type Db, getLatestResearch, getResearchOverride, saveResearchOverride, systemClock } from "@/lib/db";
import { NO_OWN_DATES, type OwnDateChanges, type OwnDateErrors, type OwnDates, WINDOW_DATES, checkOrder, windowInForce } from "./own-dates";

/** Storing a person's own dates. What they are and how they are checked is `own-dates.ts`. */
export * from "./own-dates";

export type SetOwnDatesOptions = {
  /** Who set the dates; recorded with them. */
  createdBy?: string | null;
  clock?: Clock;
};

export type SetOwnDatesResult = { ok: true; own: OwnDates; changed: boolean } | { ok: false; errors: OwnDateErrors };

/** A wine's own dates as they stand. */
export function getOwnDates(db: Db, wineId: number): OwnDates {
  const stored = getResearchOverride(db, wineId);
  return stored ? { readyFrom: stored.readyFrom, peak: stored.peak, drinkBy: stored.drinkBy } : NO_OWN_DATES;
}

/**
 * Sets or clears a person's own dates for a wine. Dates not named stay as they
 * are. Each change is stored as a new row, so what was set before is kept;
 * a change that changes nothing stores nothing.
 */
export function setOwnDates(db: Db, wineId: number, changes: OwnDateChanges, options: SetOwnDatesOptions = {}): SetOwnDatesResult {
  const before = getOwnDates(db, wineId);
  const own: OwnDates = { ...before };
  for (const date of WINDOW_DATES) {
    const change = changes[date];
    if (change !== undefined) own[date] = change;
  }

  const errors = checkOrder(windowInForce(getLatestResearch(db, wineId) ?? null, own).window, changes);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const changed = WINDOW_DATES.some((date) => own[date] !== before[date]);
  if (changed) saveResearchOverride(db, { wineId, ...own, createdBy: options.createdBy }, options.clock ?? systemClock);
  return { ok: true, own, changed };
}

/** Goes back to the researched dates. */
export function clearOwnDates(db: Db, wineId: number, options: SetOwnDatesOptions = {}): SetOwnDatesResult {
  return setOwnDates(db, wineId, NO_OWN_DATES, options);
}
