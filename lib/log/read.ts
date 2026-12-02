import { type Db, listLog } from "@/lib/db";
import type { LogBottle, LogEntry } from "./log";

/** Every bottle ever logged, in the cellar or drunk, in the order they were logged. This is what an export holds. */
export function logEntries(db: Db): LogEntry[] {
  return listLog(db).map(({ bottle, wine }) => ({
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
  }));
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
/** "1 December 2026", in the server's own time zone, as on the wine page. Empty for a date that cannot be read. */
function dayOf(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? DAY.format(date) : "";
}

/** The log as the screen shows it: each bottle with its days in words. */
export function logBottles(db: Db): LogBottle[] {
  return logEntries(db).map((entry) => ({ ...entry, addedDay: dayOf(entry.addedAt), drunkDay: dayOf(entry.consumedAt) }));
}
