import type { DrinkStatus } from "@/lib/ai/types";

/** A drinking window, as calendar years. Null where the research could not say. */
export type DrinkingWindow = {
  readyFrom: number | null;
  peak: number | null;
  drinkBy: number | null;
};

/** How many years either side of the peak year still count as "at its best now". */
export const PEAK_MARGIN_YEARS = 1;

/**
 * Where a wine stands against its drinking window today. The one place this
 * is decided: the list, the wine page and the sommelier all ask here.
 *
 * Windows are whole calendar years, so only the year of `today` matters
 * (in the server's own time zone). Checked in this order:
 *
 * 1. Past: the drink-by year is behind us.
 * 2. Hold: the ready-from year is still ahead.
 * 3. Drink up: the last year of the window, and the year before it once the
 *    peak year is behind us.
 * 4. Peak: within a year of the peak year.
 * 5. Ready: anywhere else inside the window.
 *
 * A missing date never triggers its own status (no drink-by year means never
 * Past or Drink up). With no dates at all there is nothing to say: null.
 */
export function drinkStatus(window: DrinkingWindow, today: Date): DrinkStatus | null {
  const { readyFrom, peak, drinkBy } = window;
  if (readyFrom === null && peak === null && drinkBy === null) return null;

  const year = today.getFullYear();

  if (drinkBy !== null && year > drinkBy) return "past";
  if (readyFrom !== null && year < readyFrom) return "hold";
  if (drinkBy !== null) {
    if (year === drinkBy) return "drink_up";
    if (year === drinkBy - 1 && (peak === null || year > peak)) return "drink_up";
  }
  if (peak !== null && Math.abs(year - peak) <= PEAK_MARGIN_YEARS) return "peak";
  return "ready";
}
