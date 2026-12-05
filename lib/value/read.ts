import { priceFrom } from "@/lib/ai/price";
import { type Db, listBottles, listCellar } from "@/lib/db";
import { windowInForce } from "@/lib/research/own-dates";
import { drinkStatus } from "@/lib/research/status";
import { isPaidCents } from "./money";
import { type CellarValue, type ValueWine, cellarValue } from "./value";

/**
 * Every wine with bottles in the cellar, with its status today, the price
 * estimate from its newest research and what was paid for each bottle there.
 * Four queries however many wines there are.
 */
export function valueWines(db: Db, today: Date = new Date()): ValueWine[] {
  const paid = new Map<number, (number | null)[]>();
  for (const bottle of listBottles(db, { status: "in_cellar" })) {
    const list = paid.get(bottle.wineId) ?? [];
    list.push(isPaidCents(bottle.paidCents) ? bottle.paidCents : null);
    paid.set(bottle.wineId, list);
  }
  return listCellar(db).map(({ wine, research, own }) => ({
    id: wine.id,
    producer: wine.producer,
    name: wine.name,
    vintage: wine.vintage,
    status: drinkStatus(windowInForce(research, own).window, today),
    price: priceFrom(research?.price),
    paid: paid.get(wine.id) ?? [],
  }));
}

/** What the cellar is worth today: see `cellarValue`. */
export function readCellarValue(db: Db, today: Date = new Date()): CellarValue {
  return cellarValue(valueWines(db, today));
}
