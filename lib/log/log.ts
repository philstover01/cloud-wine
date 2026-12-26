import { WINE_COLOURS, type WineColour } from "@/lib/ai/types";
import { pathStartsWith, placePath } from "@/lib/origins/ladder";
import { PLACE_SEPARATOR } from "@/lib/cellar/list";
import { normaliseForMatch } from "@/lib/wines/identity";

/**
 * The full log: every bottle ever logged, in the cellar or drunk. This file
 * holds the order it is shown in, searching and filtering it, and how bottles
 * share a line. No database here, so the screen can import it; reading the log
 * from the database is `read.ts`, and the files it exports to are `export.ts`.
 */

/** One bottle ever logged, with its wine. This is also one line of an export. */
export type LogEntry = {
  bottleId: number;
  wineId: number;
  producer: string;
  name: string;
  /** Null means non-vintage. */
  vintage: number | null;
  appellation: string | null;
  region: string | null;
  /** Not part of an export. */
  subRegion?: string | null;
  country: string | null;
  /** Not part of an export. */
  vineyard?: string | null;
  grapes: string[];
  colour: WineColour | null;
  style: string | null;
  inCellar: boolean;
  /** When the bottle was logged. ISO 8601, UTC. */
  addedAt: string;
  /** When it was drunk; null for a bottle in the cellar. ISO 8601, UTC. */
  consumedAt: string | null;
  /** 1 to 5, when the bottle was rated. */
  rating: number | null;
  note: string | null;
  /** What was paid for the bottle, in US cents. Left out when not noted. */
  paidCents?: number;
  /** The wine's estimated retail price range per bottle in whole US dollars, from its newest research. Left out when there is none. */
  estimate?: { low: number; high: number };
  /** Where a bottle in the cellar sits: "Left rack, row 3, left side, front". Left out when it has no place. */
  place?: string;
};

/** The event a bottle was opened at. */
export type LogEvent = { id: number; name: string };

/** A log entry with its days put into words on the server, so every phone reads the same. */
export type LogBottle = LogEntry & {
  /** The event the bottle was opened at, if it belongs to one. Not part of an export. */
  event: LogEvent | null;
  /** "November 1, 2026". */
  addedDay: string;
  /** "November 20, 2026"; empty for a bottle in the cellar. */
  drunkDay: string;
};

/** One line of the log screen: a bottle, or several alike that share the line. */
export type LogLine = LogBottle & {
  /** How many bottles the line stands for. Only bottles in the cellar share a line. */
  bottles: number;
};

/** The orders the log can be shown in. */
export const LOG_SORTS = ["newest", "oldest", "drunk", "producer", "vintage-old", "vintage-young", "rating", "place"] as const;
export type LogSort = (typeof LOG_SORTS)[number];
export const DEFAULT_LOG_SORT: LogSort = "newest";

const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
/** ISO 8601 in UTC sorts as text. */
const byTime = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Where a value may be missing, the ones without it come last whichever way the rest run. */
function missingLast<T>(a: T | null, b: T | null, compare: (a: T, b: T) => number): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return compare(a, b);
}
const byWine = (a: LogEntry, b: LogEntry) =>
  byText(a.producer, b.producer) ||
  byText(a.name, b.name) ||
  missingLast(a.vintage, b.vintage, (x, y) => x - y) ||
  a.wineId - b.wineId;
/** The newest logged first; bottles logged at the same moment keep the order they were logged in, reversed. */
const newestFirst = (a: LogEntry, b: LogEntry) => byTime(b.addedAt, a.addedAt) || b.bottleId - a.bottleId;

const COMPARE: Record<LogSort, (a: LogEntry, b: LogEntry) => number> = {
  newest: newestFirst,
  oldest: (a, b) => newestFirst(b, a),
  // Most recently drunk first; bottles still in the cellar after them.
  drunk: (a, b) => missingLast(a.consumedAt, b.consumedAt, (x, y) => byTime(y, x)) || newestFirst(a, b),
  producer: (a, b) => byWine(a, b) || newestFirst(a, b),
  "vintage-old": (a, b) => missingLast(a.vintage, b.vintage, (x, y) => x - y) || byWine(a, b) || newestFirst(a, b),
  "vintage-young": (a, b) => missingLast(a.vintage, b.vintage, (x, y) => y - x) || byWine(a, b) || newestFirst(a, b),
  // Best first; bottles with no rating after them.
  rating: (a, b) =>
    missingLast(a.rating, b.rating, (x, y) => y - x) || missingLast(a.consumedAt, b.consumedAt, (x, y) => byTime(y, x)) || byWine(a, b) || newestFirst(a, b),
  // Country, then region, then appellation, A to Z; wines with no country last.
  place: (a, b) =>
    missingLast(a.country?.trim() || null, b.country?.trim() || null, byText) ||
    missingLast(a.region?.trim() || null, b.region?.trim() || null, byText) ||
    missingLast(a.appellation?.trim() || null, b.appellation?.trim() || null, byText) ||
    byWine(a, b) ||
    newestFirst(a, b),
};

/** The log in the order asked for. Returns a new list. */
export function sortLog<T extends LogEntry>(entries: readonly T[], sort: LogSort = DEFAULT_LOG_SORT): T[] {
  return [...entries].sort(COMPARE[sort]);
}

/** What the log is narrowed to. An empty string means "do not narrow by this". */
export type LogFilters = {
  /** Free text: every word must appear somewhere in the wine's details, the bottle's note or the name of its event. */
  search: string;
  /** Bottles in the cellar, bottles drunk, or both. */
  show: "cellar" | "drunk" | "";
  colour: WineColour | "";
  /** A place at any rung, from the country down, as on the cellar list. Empty means every place. */
  place: string[];
};

export const NO_LOG_FILTERS: LogFilters = { search: "", show: "", colour: "", place: [] };

export function hasLogFilters(filters: LogFilters): boolean {
  return filters.search.trim() !== "" || filters.show !== "" || filters.colour !== "" || filters.place.length > 0;
}

const COLOUR_WORDS: Record<WineColour, string> = { red: "red", white: "white", rose: "rose rosé", orange: "orange" };

/** Everything a search looks through, in one normalised line. */
function searchText(entry: LogEntry & { event?: LogEvent | null }): string {
  return normaliseForMatch(
    [
      entry.producer,
      entry.name,
      entry.vintage ?? "NV non-vintage",
      entry.vineyard,
      entry.appellation,
      entry.subRegion,
      entry.region,
      entry.country,
      ...entry.grapes,
      entry.colour ? COLOUR_WORDS[entry.colour] : null,
      entry.style,
      entry.note,
      entry.event?.name ?? null,
    ]
      .filter((part) => part !== null && part !== undefined && part !== "")
      .join(" "),
  );
}

/**
 * The bottles that match every filter, in the order given. Search works as on
 * the cellar list: case, accents and punctuation are ignored, and words may
 * match in any order and in part.
 */
export function filterLog<T extends LogEntry>(entries: readonly T[], filters: LogFilters): T[] {
  const words = normaliseForMatch(filters.search).split(" ").filter(Boolean);
  return entries.filter((entry) => {
    if (filters.show !== "" && entry.inCellar !== (filters.show === "cellar")) return false;
    if (filters.colour !== "" && entry.colour !== filters.colour) return false;
    if (filters.place.length > 0 && !pathStartsWith(placePath(entry), filters.place)) return false;
    if (words.length === 0) return true;
    const text = searchText(entry);
    return words.every((word) => text.includes(word));
  });
}

/**
 * Bottles of one wine in the cellar that were logged on the same day share a
 * line when they sit next to each other in the list (a case of twelve is one
 * line, "12 bottles"). A bottle that has been drunk always has its own line:
 * it has its own day, rating, note and event.
 */
export function logLines(bottles: readonly LogBottle[]): LogLine[] {
  const lines: LogLine[] = [];
  for (const bottle of bottles) {
    const last = lines.at(-1);
    if (last && last.inCellar && bottle.inCellar && last.wineId === bottle.wineId && last.addedDay === bottle.addedDay) {
      last.bottles += 1;
    } else {
      lines.push({ ...bottle, bottles: 1 });
    }
  }
  return lines;
}

export type LogTotals = { bottles: number; wines: number; inCellar: number; drunk: number };

export function logTotals(entries: readonly LogEntry[]): LogTotals {
  const inCellar = entries.filter((entry) => entry.inCellar).length;
  return {
    bottles: entries.length,
    wines: new Set(entries.map((entry) => entry.wineId)).size,
    inCellar,
    drunk: entries.length - inCellar,
  };
}

/** What the page address holds: the filters and the order. */
export type LogView = { filters: LogFilters; sort: LogSort };

type Query = Record<string, string | string[] | undefined>;

/** The view from the page address (`/log?show=drunk&sort=rating`), so coming back to the log finds it as it was left. Anything odd is dropped. */
export function parseLogView(query: Query): LogView {
  const text = (key: string) => {
    const value = query[key];
    return (Array.isArray(value) ? value[0] : value)?.slice(0, 100) ?? "";
  };
  const colour = text("colour");
  const show = text("show");
  const sort = text("sort");
  const place = (Array.isArray(query.place) ? query.place[0] : query.place)?.slice(0, 400) ?? "";
  const rungs = place
    .split(PLACE_SEPARATOR)
    .map((rung) => rung.trim())
    .filter(Boolean)
    .slice(0, 8);
  // An older address named a country and a region: they are the same place on the ladder.
  const older = text("country").trim() || text("region").trim();
  return {
    filters: {
      search: text("q"),
      show: show === "cellar" || show === "drunk" ? show : "",
      colour: (WINE_COLOURS as readonly string[]).includes(colour) ? (colour as WineColour) : "",
      place: rungs.length > 0 ? rungs : older ? placePath({ country: text("country"), region: text("region") }) : [],
    },
    sort: (LOG_SORTS as readonly string[]).includes(sort) ? (sort as LogSort) : DEFAULT_LOG_SORT,
  };
}

/** The other way: "" for the log as it first opens, otherwise "?show=drunk&sort=rating". */
export function logViewQuery({ filters, sort }: LogView): string {
  const params = new URLSearchParams();
  if (filters.search.trim() !== "") params.set("q", filters.search.trim());
  if (filters.show !== "") params.set("show", filters.show);
  if (filters.colour !== "") params.set("colour", filters.colour);
  if (filters.place.length > 0) params.set("place", filters.place.join(PLACE_SEPARATOR));
  if (sort !== DEFAULT_LOG_SORT) params.set("sort", sort);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}
