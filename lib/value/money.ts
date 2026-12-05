/**
 * Money as the app shows and takes it: US dollars only. What a person paid is
 * kept in cents; price estimates are whole dollars. No database here, so the
 * forms, the routes and the screens share it.
 */

/** The most a person can say they paid for one bottle, in US dollars. */
export const MAX_PAID_DOLLARS = 100_000;

export type ParsedPaid = { ok: true; cents: number | null } | { ok: false; error: string };

export const PAID_ERROR = "Type what one bottle cost, like 24 or 24.50.";
const TOO_MUCH = "That is more than one bottle is likely to cost. Check the amount.";

/**
 * What one bottle cost, from a form field ("$24.50", "1,200", "24") or a JSON
 * number of dollars. Empty, null or left out means "not noted". At most two
 * places after the point.
 */
export function parsePaid(value: unknown): ParsedPaid {
  if (value === undefined || value === null) return { ok: true, cents: null };
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { ok: false, error: PAID_ERROR };
    text = String(value);
  } else if (typeof value === "string") {
    text = value.trim().replace(/^\$\s*/, "").replace(/,(?=\d{3}(\D|$))/g, "");
    if (text === "") return { ok: true, cents: null };
  } else {
    return { ok: false, error: PAID_ERROR };
  }
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return { ok: false, error: PAID_ERROR };
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (cents > MAX_PAID_DOLLARS * 100) return { ok: false, error: TOO_MUCH };
  return { ok: true, cents };
}

/** True for a stored amount the app will show: whole cents, not below zero. */
export const isPaidCents = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_PAID_DOLLARS * 100;

const WHOLE = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const CENTS = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });

/** "$1,250". */
export const formatDollars = (dollars: number): string => WHOLE.format(dollars);

/** "$24.50", or "$24" for whole dollars. */
export const formatCents = (cents: number): string => (cents % 100 === 0 ? WHOLE.format(cents / 100) : CENTS.format(cents / 100));

/** The amount as a form field holds it: "24.50", "24", or empty. */
export const paidFieldText = (cents: number | null): string =>
  cents === null ? "" : cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);

/** "$40 to $55", or "$40" when both ends are the same. */
export function rangeText(low: number, high: number): string {
  return low === high ? formatDollars(low) : `${formatDollars(low)} to ${formatDollars(high)}`;
}
