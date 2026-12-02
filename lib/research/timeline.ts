import type { DrinkingWindow } from "./status";

/**
 * A drinking window laid out along a line, for the wine page. Positions are
 * percentages from the left edge of the line.
 *
 * Windows are whole calendar years and a wine is still inside its window all
 * through the drink-by year (see `drinkStatus`), so the window runs from the
 * start of the ready-from year to the end of the drink-by year, the peak sits
 * in the middle of its year, and today sits where the day falls in its year.
 */
export type WindowTimeline = {
  /** The years at the two ends of the line. */
  fromYear: number;
  toYear: number;
  /**
   * The stretch the wine is good to drink. An open side means that date is not
   * known, and the stretch runs to that end of the line. Null when neither the
   * ready-from nor the drink-by year is known.
   */
  span: { start: number; end: number; openStart: boolean; openEnd: boolean } | null;
  /** Where the peak year sits, when there is one. */
  peak: number | null;
  /** Where today sits. */
  today: number;
};

/** How far through its year a day is, from 0 to just under 1. */
function yearFraction(day: Date): number {
  const year = day.getFullYear();
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  return Math.min(Math.max((day.getTime() - start) / (end - start), 0), 0.999);
}

/** Null when the window has no dates at all: there is nothing to draw. */
export function windowTimeline(window: DrinkingWindow, today: Date): WindowTimeline | null {
  const { readyFrom, peak, drinkBy } = window;
  const dates = [readyFrom, peak, drinkBy].filter((year): year is number => year !== null);
  if (dates.length === 0) return null;

  // A year of air either side, so nothing sits hard against an edge.
  const thisYear = today.getFullYear();
  const fromYear = Math.min(...dates, thisYear) - 1;
  const toYear = Math.max(...dates, thisYear) + 2;
  const at = (point: number) => ((point - fromYear) / (toYear - fromYear)) * 100;

  return {
    fromYear,
    toYear,
    span:
      readyFrom === null && drinkBy === null
        ? null
        : {
            start: readyFrom === null ? 0 : at(readyFrom),
            end: drinkBy === null ? 100 : at(drinkBy + 1),
            openStart: readyFrom === null,
            openEnd: drinkBy === null,
          },
    peak: peak === null ? null : at(peak + 0.5),
    today: at(thisYear + yearFraction(today)),
  };
}
