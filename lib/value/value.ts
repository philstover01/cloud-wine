/**
 * What the cellar is worth: totals worked out from each wine's estimated
 * retail price and what the household paid. Estimates, never an appraisal.
 * No database here (reading is `read.ts`), so screens and tests can use it.
 *
 * A bottle with no price found adds nothing to the estimate and is counted
 * as unpriced; a bottle with no amount paid adds nothing to the total paid.
 * Nothing is ever guessed to fill a gap.
 */
import type { DrinkStatus, PriceEstimate } from "@/lib/ai/types";
import { URGENCY_ORDER, countOf } from "@/lib/cellar/list";
import { rangeText } from "./money";

/** One wine with bottles in the cellar, as the value is worked out from it. */
export type ValueWine = {
  id: number;
  producer: string;
  name: string;
  /** Null means non-vintage. */
  vintage: number | null;
  status: DrinkStatus | null;
  /** The estimate per bottle from the newest research; null when it found no reliable price, or there is no research. */
  price: PriceEstimate | null;
  /** What was paid for each of its bottles in the cellar, in cents; null where not noted. One entry per bottle. */
  paid: (number | null)[];
};

/** A total estimate in whole dollars. */
export type Range = { low: number; high: number };

/** A wine on the value screen: its estimate per bottle and for all its bottles. */
export type ValuedWine = ValueWine & {
  bottles: number;
  /** For all its bottles in the cellar; null with no price. */
  total: Range | null;
};

export type StatusValue = {
  status: DrinkStatus | null;
  bottles: number;
  /** Of those, how many have a price estimate. */
  priced: number;
  /** For the priced bottles; null when none is priced. */
  estimate: Range | null;
};

export type CellarValue = {
  /** Bottles in the cellar. */
  bottles: number;
  /** Of those, how many have a price estimate. */
  priced: number;
  /** For the priced bottles; null when none is priced. */
  estimate: Range | null;
  /** What was paid, where it was noted. Null when it was noted for no bottle. */
  paid: { cents: number; bottles: number } | null;
  /** Priced wines, the dearest bottle first (by the middle of its range). At most `MOST_VALUABLE`. */
  mostValuable: ValuedWine[];
  /** By drinking status, the most urgent first; only statuses that have bottles. */
  byStatus: StatusValue[];
  /** Priced bottles at Drink up or Past: worth something, and best opened soon. Null when there are none. */
  pastBest: { bottles: number; estimate: Range } | null;
};

/** How many wines the "most valuable" list holds. */
export const MOST_VALUABLE = 5;

const middle = (price: PriceEstimate) => (price.low + price.high) / 2;

function add(range: Range | null, price: PriceEstimate, bottles: number): Range {
  return { low: (range?.low ?? 0) + price.low * bottles, high: (range?.high ?? 0) + price.high * bottles };
}

/** Bottles at these statuses are past their best or close to it. */
const PAST_BEST: readonly (DrinkStatus | null)[] = ["drink_up", "past"];

export function cellarValue(wines: readonly ValueWine[]): CellarValue {
  let bottles = 0;
  let priced = 0;
  let estimate: Range | null = null;
  let paidCents = 0;
  let paidBottles = 0;
  const past: { bottles: number; estimate: Range | null } = { bottles: 0, estimate: null };
  const byStatus = new Map<DrinkStatus | null, StatusValue>();
  const valued: ValuedWine[] = [];

  for (const wine of wines) {
    const count = wine.paid.length;
    if (count === 0) continue;
    bottles += count;
    for (const cents of wine.paid) {
      if (cents === null) continue;
      paidCents += cents;
      paidBottles += 1;
    }
    const group = byStatus.get(wine.status) ?? { status: wine.status, bottles: 0, priced: 0, estimate: null };
    group.bottles += count;
    byStatus.set(wine.status, group);

    if (!wine.price) continue;
    priced += count;
    estimate = add(estimate, wine.price, count);
    group.priced += count;
    group.estimate = add(group.estimate, wine.price, count);
    if (PAST_BEST.includes(wine.status)) {
      past.bottles += count;
      past.estimate = add(past.estimate, wine.price, count);
    }
    valued.push({ ...wine, bottles: count, total: add(null, wine.price, count) });
  }

  valued.sort((a, b) => middle(b.price!) - middle(a.price!) || b.bottles - a.bottles || a.id - b.id);
  return {
    bottles,
    priced,
    estimate,
    paid: paidBottles > 0 ? { cents: paidCents, bottles: paidBottles } : null,
    mostValuable: valued.slice(0, MOST_VALUABLE),
    byStatus: URGENCY_ORDER.map((status) => byStatus.get(status)).filter((group): group is StatusValue => Boolean(group)),
    pastBest: past.estimate ? { bottles: past.bottles, estimate: past.estimate } : null,
  };
}

/**
 * The "Cellar value" line on the cellar home: "Cellar value: an estimated
 * $2,400 to $3,100", saying how many bottles have no price yet. Null for an
 * empty cellar.
 */
export function cellarValueLine(value: CellarValue): string | null {
  if (value.bottles === 0) return null;
  if (!value.estimate) return "Cellar value: no prices found yet";
  const unpriced = value.bottles - value.priced;
  const rest = unpriced > 0 ? ` (${countOf(unpriced, "bottle")} with no price)` : "";
  return `Cellar value: an estimated ${rangeText(value.estimate.low, value.estimate.high)}${rest}`;
}
