import { type Confidence, DRINK_STATUSES, type DrinkStatus, WINE_COLOURS, type WineColour } from "@/lib/ai/types";
import type { WindowDate } from "@/lib/research/own-dates";
import type { ResearchState } from "@/lib/research/state";
import type { DrinkingWindow } from "@/lib/research/status";
import { normaliseForMatch } from "@/lib/wines/identity";

/**
 * The cellar as a list: the order it is shown in, searching and filtering it,
 * and the "drink soon" strip. No database in this file, so the screen can
 * import it; reading the cellar from the database is `inventory.ts`.
 */

/** One wine in the cellar, as the list shows it. */
export type CellarWine = {
  id: number;
  producer: string;
  name: string;
  /** Null means non-vintage. */
  vintage: number | null;
  appellation: string | null;
  region: string | null;
  country: string | null;
  grapes: string[];
  colour: WineColour | null;
  /** Bottles in the cellar now. */
  bottles: number;
  /** Where the wine stands today; null until it has a drinking window. */
  status: DrinkStatus | null;
  /** The dates in force: the person's own where they set one, the researched ones otherwise. */
  window: DrinkingWindow;
  /** Which of those dates are the person's own. */
  own: Record<WindowDate, boolean>;
  /** How sure the research is; null until the wine has been researched. */
  confidence: Confidence | null;
  /** Address of the newest label photo, if the wine has one. */
  photo: string | null;
  /** Where the wine's research stands: waiting, running, paused, done, failed, or never asked for. */
  research: ResearchState;
};

/**
 * Most urgent first: wines whose window has closed or is closing, then the
 * ones at their best, then the rest of the drinkable ones, then the ones to
 * leave alone. Wines with no window yet come last.
 */
export const URGENCY_ORDER: readonly (DrinkStatus | null)[] = ["past", "drink_up", "peak", "ready", "hold", null];

const rank = (status: DrinkStatus | null) => URGENCY_ORDER.indexOf(status);

/** The year that decides the order within a status: when to start for Hold, when to finish for the rest. */
const decidingYear = (wine: CellarWine): number =>
  (wine.status === "hold" ? wine.window.readyFrom : wine.window.drinkBy) ?? Number.POSITIVE_INFINITY;

const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });

/** Orders two wines by urgency; within a status the earlier year first, then by name. */
export function compareByUrgency(a: CellarWine, b: CellarWine): number {
  const years = decidingYear(a) - decidingYear(b);
  return (
    rank(a.status) - rank(b.status) ||
    // Infinity minus Infinity is not a number: two wines without the year are level.
    (Number.isNaN(years) ? 0 : years) ||
    byText(a.producer, b.producer) ||
    byText(a.name, b.name) ||
    (a.vintage ?? Number.POSITIVE_INFINITY) - (b.vintage ?? Number.POSITIVE_INFINITY) ||
    a.id - b.id
  );
}

/** The cellar in the order it is shown. Returns a new list. */
export function sortByUrgency(wines: readonly CellarWine[]): CellarWine[] {
  return [...wines].sort(compareByUrgency);
}

/** The statuses that put a wine in the "drink soon" strip. */
export const DRINK_SOON: readonly DrinkStatus[] = ["past", "drink_up"];
export const DRINK_SOON_LIMIT = 12;

/** The wines to open before the others: window closed or closing, most urgent first. */
export function drinkSoon(wines: readonly CellarWine[], limit = DRINK_SOON_LIMIT): CellarWine[] {
  return sortByUrgency(wines.filter((wine) => wine.status !== null && DRINK_SOON.includes(wine.status))).slice(0, limit);
}

/** What the list is narrowed to. An empty string means "do not narrow by this". */
export type CellarFilters = {
  /** Free text: every word must appear somewhere in the wine's details. */
  search: string;
  colour: WineColour | "";
  country: string;
  /** Only counts together with `country` (which may be empty for a wine with no country). */
  region: string;
  /** "none" is wines with no window yet. */
  status: DrinkStatus | "none" | "";
};

export const NO_FILTERS: CellarFilters = { search: "", colour: "", country: "", region: "", status: "" };

export function hasFilters(filters: CellarFilters): boolean {
  return (
    filters.search.trim() !== "" || filters.colour !== "" || filters.country !== "" || filters.region !== "" || filters.status !== ""
  );
}

type Query = Record<string, string | string[] | undefined>;

/** Filters from the page address (`/?q=syrah&status=peak`), so going back to the list keeps them. Anything odd is dropped. */
export function parseCellarFilters(query: Query): CellarFilters {
  const text = (key: string) => {
    const value = query[key];
    return (Array.isArray(value) ? value[0] : value)?.slice(0, 100) ?? "";
  };
  const colour = text("colour");
  const status = text("status");
  return {
    search: text("q"),
    colour: (WINE_COLOURS as readonly string[]).includes(colour) ? (colour as WineColour) : "",
    country: text("country").trim(),
    region: text("region").trim(),
    status: status === "none" || (DRINK_STATUSES as readonly string[]).includes(status) ? (status as CellarFilters["status"]) : "",
  };
}

/** The other way: "" for no filters, otherwise "?q=syrah&status=peak". */
export function cellarFiltersQuery(filters: CellarFilters): string {
  const params = new URLSearchParams();
  if (filters.search.trim() !== "") params.set("q", filters.search.trim());
  if (filters.colour !== "") params.set("colour", filters.colour);
  if (filters.country !== "") params.set("country", filters.country);
  if (filters.region !== "") params.set("region", filters.region);
  if (filters.status !== "") params.set("status", filters.status);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

const COLOUR_WORDS: Record<WineColour, string> = { red: "red", white: "white", rose: "rose rosé", orange: "orange" };

/** Everything a search looks through, in one normalised line. */
function searchText(wine: CellarWine): string {
  return normaliseForMatch(
    [
      wine.producer,
      wine.name,
      wine.vintage ?? "NV non-vintage",
      wine.appellation,
      wine.region,
      wine.country,
      ...wine.grapes,
      wine.colour ? COLOUR_WORDS[wine.colour] : null,
    ]
      .filter((part) => part !== null && part !== "")
      .join(" "),
  );
}

const same = (a: string | null, b: string) => normaliseForMatch(a ?? "") === normaliseForMatch(b);

/**
 * The wines that match every filter, in the order given. Search ignores case,
 * accents and punctuation, and words may match in any order and in part
 * ("cote rot" finds "Côte-Rôtie").
 */
export function filterCellar(wines: readonly CellarWine[], filters: CellarFilters): CellarWine[] {
  const words = normaliseForMatch(filters.search).split(" ").filter(Boolean);
  return wines.filter((wine) => {
    if (filters.colour !== "" && wine.colour !== filters.colour) return false;
    if (filters.status !== "" && (wine.status ?? "none") !== filters.status) return false;
    if (filters.country !== "" && !same(wine.country, filters.country)) return false;
    if (filters.region !== "" && !(same(wine.region, filters.region) && same(wine.country, filters.country))) return false;
    if (words.length === 0) return true;
    const text = searchText(wine);
    return words.every((word) => text.includes(word));
  });
}

/** A country in the cellar and the regions of it that wines name. */
export type Place = { country: string; regions: string[] };

/**
 * The countries and regions to offer as filters, A to Z. Spellings that differ
 * only in case or accents are one place, shown as first met. Regions of wines
 * with no country are listed under an empty country, last.
 */
export function cellarPlaces(wines: readonly Pick<CellarWine, "country" | "region">[]): Place[] {
  const places = new Map<string, { country: string; regions: Map<string, string> }>();
  for (const wine of wines) {
    const country = wine.country?.trim() ?? "";
    const region = wine.region?.trim() ?? "";
    if (country === "" && region === "") continue;
    const key = normaliseForMatch(country);
    const place = places.get(key) ?? { country, regions: new Map<string, string>() };
    places.set(key, place);
    const regionKey = normaliseForMatch(region);
    if (region !== "" && !place.regions.has(regionKey)) place.regions.set(regionKey, region);
  }
  return [...places.values()]
    .map(({ country, regions }) => ({ country, regions: [...regions.values()].sort(byText) }))
    .sort((a, b) => Number(a.country === "") - Number(b.country === "") || byText(a.country, b.country));
}

export type CellarTotals = { wines: number; bottles: number };

export function cellarTotals(wines: readonly CellarWine[]): CellarTotals {
  return { wines: wines.length, bottles: wines.reduce((sum, wine) => sum + wine.bottles, 0) };
}

/** One status heading on the cellar list and the wines under it. */
export type StatusGroup = { status: DrinkStatus | null; wines: CellarWine[]; bottles: number };

/**
 * The list under status headings in urgency order (Past, Drink up, Peak,
 * Ready, Hold, then wines with no window yet), each keeping the order it was
 * given. Statuses with no wine are left out.
 */
export function groupByStatus(wines: readonly CellarWine[]): StatusGroup[] {
  return URGENCY_ORDER.flatMap((status) => {
    const under = wines.filter((wine) => wine.status === status);
    return under.length === 0 ? [] : [{ status, wines: under, bottles: cellarTotals(under).bottles }];
  });
}

/** "1 bottle", "23 bottles". */
export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The one line of dates a list row shows, and which date it rests on (for "your date" and confidence). */
export type WindowLine = { text: string; date: WindowDate };

/**
 * The date that matters most for where the wine stands, in plain words:
 * "Ready from 2029", "At its best now", "Drink by 2031". Null when the window
 * has no date worth showing.
 */
export function windowLine(status: DrinkStatus | null, window: DrinkingWindow, year: number): WindowLine | null {
  const { readyFrom, peak, drinkBy } = window;
  const by = (): WindowLine | null => (drinkBy === null ? null : { text: `Drink by ${drinkBy}`, date: "drinkBy" });
  switch (status) {
    case null:
      return null;
    case "hold":
      return readyFrom === null ? null : { text: `Ready from ${readyFrom}`, date: "readyFrom" };
    case "peak":
      return { text: "At its best now", date: "peak" };
    case "ready":
      return peak !== null && peak > year ? { text: `At its best around ${peak}`, date: "peak" } : by();
    case "drink_up":
      return by();
    case "past":
      return drinkBy === null ? null : { text: `Was best by ${drinkBy}`, date: "drinkBy" };
  }
}
