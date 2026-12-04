import { type Confidence, DRINK_STATUSES, type DrinkStatus, WINE_COLOURS, type WineColour } from "@/lib/ai/types";
import type { WindowDate } from "@/lib/research/own-dates";
import type { ResearchState } from "@/lib/research/state";
import type { DrinkingWindow } from "@/lib/research/status";
import { type PlaceNode, pathStartsWith, placePath, placeTree } from "@/lib/origins/ladder";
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
  /** Left out by callers that do not know it. */
  subRegion?: string | null;
  country: string | null;
  vineyard?: string | null;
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
  /** Where its bottles sit in the cabinet, the one to reach for first first; empty or left out when none is noted. */
  places?: string[];
};

/** A wine's place on the cellar list: "Middle rack, row 7, left side, front", "… and 2 more places". Null when none is noted. */
export function placeLine(places: readonly string[] | undefined): string | null {
  if (!places || places.length === 0) return null;
  const more = places.length - 1;
  return more === 0 ? places[0] : `${places[0]} and ${more === 1 ? "1 more place" : `${more} more places`}`;
}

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
  /**
   * A place at any rung, from the country down: ["United States", "California",
   * "Santa Ynez Valley"] keeps the wines whose place is there or under it
   * (`placePath`). Empty means every place.
   */
  place: string[];
  /** "none" is wines with no window yet. */
  status: DrinkStatus | "none" | "";
};

export const NO_FILTERS: CellarFilters = { search: "", colour: "", place: [], status: "" };

export function hasFilters(filters: CellarFilters): boolean {
  return filters.search.trim() !== "" || filters.colour !== "" || filters.place.length > 0 || filters.status !== "";
}

/** How a place is written in the page address: its rungs joined by "›". */
export const PLACE_SEPARATOR = "›";

type Query = Record<string, string | string[] | undefined>;

/** Filters from the page address (`/?q=syrah&status=peak`), so going back to the list keeps them. Anything odd is dropped. */
export function parseCellarFilters(query: Query): CellarFilters {
  const text = (key: string) => {
    const value = query[key];
    return (Array.isArray(value) ? value[0] : value)?.slice(0, 100) ?? "";
  };
  const colour = text("colour");
  const status = text("status");
  const placeValue = query.place;
  const place = (Array.isArray(placeValue) ? placeValue[0] : placeValue)?.slice(0, 400) ?? "";
  const rungs = place
    .split(PLACE_SEPARATOR)
    .map((rung) => rung.trim())
    .filter(Boolean)
    .slice(0, 8);
  // An older address named a country and a region: they are the same place on the ladder.
  const older = text("country").trim() || text("region").trim();
  return {
    search: text("q"),
    colour: (WINE_COLOURS as readonly string[]).includes(colour) ? (colour as WineColour) : "",
    place: rungs.length > 0 ? rungs : older ? placePath({ country: text("country"), region: text("region") }) : [],
    status: status === "none" || (DRINK_STATUSES as readonly string[]).includes(status) ? (status as CellarFilters["status"]) : "",
  };
}

/** The other way: "" for no filters, otherwise "?q=syrah&status=peak". */
export function cellarFiltersQuery(filters: CellarFilters): string {
  const params = new URLSearchParams();
  if (filters.search.trim() !== "") params.set("q", filters.search.trim());
  if (filters.colour !== "") params.set("colour", filters.colour);
  if (filters.place.length > 0) params.set("place", filters.place.join(PLACE_SEPARATOR));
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
      wine.vineyard,
      wine.appellation,
      wine.subRegion,
      wine.region,
      wine.country,
      ...wine.grapes,
      wine.colour ? COLOUR_WORDS[wine.colour] : null,
    ]
      .filter((part) => part !== null && part !== undefined && part !== "")
      .join(" "),
  );
}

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
    if (filters.place.length > 0 && !pathStartsWith(placePath(wine), filters.place)) return false;
    if (words.length === 0) return true;
    const text = searchText(wine);
    return words.every((word) => text.includes(word));
  });
}

/**
 * The places to offer as filters: a tree from the countries down to the most
 * specific places the wines name, each with how many bottles are there or
 * under it (`placeTree`). A to Z at every rung.
 */
export function cellarPlaces(
  wines: readonly Pick<CellarWine, "country" | "region" | "subRegion" | "appellation" | "bottles">[],
): PlaceNode[] {
  return placeTree(wines.map((wine) => ({ path: placePath(wine), count: wine.bottles })));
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
