import { priceFrom } from "@/lib/ai/price";
import { placesByBottle } from "@/lib/cabinet/addresses";
import { type Db, listEventLinks, listLatestPrices, listLog, listWines } from "@/lib/db";
import { isPaidCents } from "@/lib/value/money";
import type { LogBottle, LogEntry, LogEvent } from "./log";

/** Every bottle ever logged, in the cellar or drunk, in the order they were logged. This is what an export holds. */
export function logEntries(db: Db): LogEntry[] {
  const prices = listLatestPrices(db);
  const places = placesByBottle(db);
  return listLog(db).map(({ bottle, wine }) => {
    const price = priceFrom(prices.get(wine.id));
    const place = bottle.status === "in_cellar" ? places.get(bottle.id)?.address : undefined;
    return {
      bottleId: bottle.id,
      wineId: wine.id,
      producer: wine.producer,
      name: wine.name,
      vintage: wine.vintage,
      appellation: wine.appellation,
      region: wine.region,
      country: wine.country,
      grapes: wine.grapes,
      colour: wine.colour,
      style: wine.style,
      inCellar: bottle.status === "in_cellar",
      addedAt: bottle.addedAt,
      consumedAt: bottle.status === "consumed" ? bottle.consumedAt : null,
      rating: bottle.rating,
      note: bottle.note,
      ...(isPaidCents(bottle.paidCents) ? { paidCents: bottle.paidCents } : {}),
      ...(price ? { estimate: { low: price.low, high: price.high } } : {}),
      ...(place ? { place } : {}),
    };
  });
}

const DAY = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" });
/** "December 1, 2026", in the server's own time zone, as on the wine page. Empty for a date that cannot be read. */
function dayOf(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? DAY.format(date) : "";
}

/** The log as the screen shows it: each bottle with its days in words and the event it was opened at. */
export function logBottles(db: Db): LogBottle[] {
  const eventOf = new Map<number, LogEvent>();
  for (const { event, bottle } of listEventLinks(db)) eventOf.set(bottle.id, { id: event.id, name: event.name });
  // The sub-region and vineyard are not part of an export, but the screen browses by them.
  const deeper = new Map(listWines(db).map((wine) => [wine.id, { subRegion: wine.subRegion, vineyard: wine.vineyard }]));
  return logEntries(db).map((entry) => ({
    ...entry,
    ...deeper.get(entry.wineId),
    addedDay: dayOf(entry.addedAt),
    drunkDay: dayOf(entry.consumedAt),
    event: entry.inCellar ? null : (eventOf.get(entry.bottleId) ?? null),
  }));
}
