import { WINDOW_DATES, type WindowDate } from "./own-dates";

/**
 * What a new research run changed about a wine's drinking window, in one line
 * for the drinking window screen: "Drink by moved from 2028 to 2029."
 *
 * No database in here, so the screen can import it.
 */

type Dates = Record<WindowDate, number | null>;

const LABELS: Record<WindowDate, string> = { readyFrom: "Ready from", peak: "At its best", drinkBy: "Drink by" };

/**
 * `before` and `after` are the researched dates (not a person's own); `before`
 * is null when the wine had not been researched. `own` says which dates the
 * person has set by hand, since those stay whatever the research says.
 */
export function windowChangeLine(
  before: Dates | null,
  after: Dates | null,
  own: Partial<Record<WindowDate, boolean>> = {},
): string {
  if (!after) return "The research is in.";
  if (!before) return "The research is in.";

  const parts: string[] = [];
  for (const date of WINDOW_DATES) {
    const was = before[date];
    const now = after[date];
    if (was === now) continue;
    const label = parts.length === 0 ? LABELS[date] : LABELS[date].toLowerCase();
    let part: string;
    if (was !== null && now !== null) part = `${label} moved from ${was} to ${now}`;
    else if (now !== null) part = `${label} is now ${now}`;
    else part = `${label} is no longer given (it was ${was})`;
    if (own[date]) part += ", but your own date stays";
    parts.push(part);
  }
  if (parts.length === 0) return "The research is in. The dates did not change.";
  return `${parts.join("; ")}.`;
}
