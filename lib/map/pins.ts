import { normaliseForMatch } from "@/lib/wines/identity";

/**
 * The map: where the wines come from. This file turns bottles into pins, one
 * pin per place with its bottle count and its wines, and merges pins that
 * would sit on top of each other at the zoom the map is at. No database and no
 * map library here, so the screen can import it; reading the bottles from the
 * database is `read.ts`, and drawing is `components/CellarMap.tsx`.
 */

/** One bottle ever logged, with what the map needs of its wine. */
export type MapBottle = {
  wineId: number;
  producer: string;
  name: string;
  /** Null means non-vintage. */
  vintage: number | null;
  appellation: string | null;
  region: string | null;
  country: string | null;
  /** The wine's point (`wines.lat`, `wines.lng`); null when its place is not known. */
  lat: number | null;
  lng: number | null;
  inCellar: boolean;
};

/** What the map shows: the bottles in the cellar now, or every bottle ever logged. */
export const MAP_SCOPES = ["cellar", "all"] as const;
export type MapScope = (typeof MAP_SCOPES)[number];
export const DEFAULT_MAP_SCOPE: MapScope = "cellar";

/** A wine at a pin, with how many of its bottles the pin counts. */
export type PinWine = {
  wineId: number;
  producer: string;
  name: string;
  vintage: number | null;
  bottles: number;
};

/** One place on the map: every wine that shares its point. */
export type MapPin = {
  /** Stable for a point, whatever the map shows: "45.1200,7.0500". */
  id: string;
  /** The place in words: the appellation, else the region, else the country. */
  name: string;
  lat: number;
  lng: number;
  bottles: number;
  /** A to Z by producer. */
  wines: PinWine[];
};

export type MapPins = {
  /** Most bottles first. */
  pins: MapPin[];
  /** Wines with no point, so they cannot be drawn. */
  unplaced: { wines: PinWine[]; bottles: number };
};

const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });
const byWine = (a: PinWine, b: PinWine) =>
  byText(a.producer, b.producer) ||
  byText(a.name, b.name) ||
  Number(a.vintage === null) - Number(b.vintage === null) ||
  (a.vintage ?? 0) - (b.vintage ?? 0) ||
  a.wineId - b.wineId;

const isPoint = (lat: number | null, lng: number | null): boolean =>
  lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Wines of one appellation share a point exactly (CW-40); four decimals (about ten metres) also absorbs rounding. */
const pointId = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

const placeName = (bottle: Pick<MapBottle, "appellation" | "region" | "country">): string =>
  bottle.appellation?.trim() || bottle.region?.trim() || bottle.country?.trim() || "";

function countWines(bottles: readonly MapBottle[]): PinWine[] {
  const wines = new Map<number, PinWine>();
  for (const bottle of bottles) {
    const wine = wines.get(bottle.wineId) ?? {
      wineId: bottle.wineId,
      producer: bottle.producer,
      name: bottle.name,
      vintage: bottle.vintage,
      bottles: 0,
    };
    wine.bottles += 1;
    wines.set(bottle.wineId, wine);
  }
  return [...wines.values()].sort(byWine);
}

/** The name most of the bottles at a point go by; spellings that differ only in case or accents are one name. */
function commonName(bottles: readonly MapBottle[]): string {
  const names = new Map<string, { name: string; bottles: number }>();
  for (const bottle of bottles) {
    const name = placeName(bottle);
    if (name === "") continue;
    const key = normaliseForMatch(name);
    const seen = names.get(key) ?? { name, bottles: 0 };
    seen.bottles += 1;
    names.set(key, seen);
  }
  const [first] = [...names.values()].sort((a, b) => b.bottles - a.bottles || byText(a.name, b.name));
  return first?.name ?? "Somewhere without a name";
}

/**
 * The pins for the map: one per place, counting the bottles in the cellar
 * (`"cellar"`) or every bottle ever logged (`"all"`). A drunk bottle is never
 * counted in the cellar, and a wine with none left there has no pin. Wines
 * without a point are returned apart, never dropped silently.
 */
export function mapPins(bottles: readonly MapBottle[], scope: MapScope = DEFAULT_MAP_SCOPE): MapPins {
  const counted = scope === "all" ? bottles : bottles.filter((bottle) => bottle.inCellar);
  const atPoint = new Map<string, MapBottle[]>();
  const nowhere: MapBottle[] = [];
  for (const bottle of counted) {
    if (!isPoint(bottle.lat, bottle.lng)) {
      nowhere.push(bottle);
      continue;
    }
    const id = pointId(bottle.lat as number, bottle.lng as number);
    const group = atPoint.get(id);
    if (group) group.push(bottle);
    else atPoint.set(id, [bottle]);
  }
  const pins = [...atPoint.entries()]
    .map(([id, group]): MapPin => ({
      id,
      name: commonName(group),
      lat: group[0].lat as number,
      lng: group[0].lng as number,
      bottles: group.length,
      wines: countWines(group),
    }))
    .sort((a, b) => b.bottles - a.bottles || byText(a.name, b.name) || byText(a.id, b.id));
  return { pins, unplaced: { wines: countWines(nowhere), bottles: nowhere.length } };
}

/** Pins drawn as one mark because they would overlap at this zoom. A group of one is a place on its own. */
export type PinGroup = {
  /** The id of its biggest pin. */
  id: string;
  lat: number;
  lng: number;
  bottles: number;
  /** Most bottles first; never empty. */
  pins: MapPin[];
};

/** A point in pixels on the whole world at a zoom (Web Mercator, 256px tiles at zoom 0). */
function worldPixels(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const size = 256 * 2 ** zoom;
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

/** Marks are 44px across, so centres closer than this would overlap. */
export const PIN_SPACING = 48;

/**
 * Merges pins that would overlap at a zoom into one mark with their bottles
 * added up. The biggest pin of a group gives it its position, so a mark does
 * not jump when a small neighbour joins it. Zooming in far enough gives every
 * place its own mark again.
 */
export function groupPins(pins: readonly MapPin[], zoom: number, spacing: number = PIN_SPACING): PinGroup[] {
  const groups: (PinGroup & { x: number; y: number })[] = [];
  const bigFirst = [...pins].sort((a, b) => b.bottles - a.bottles || byText(a.name, b.name) || byText(a.id, b.id));
  for (const pin of bigFirst) {
    const { x, y } = worldPixels(pin.lat, pin.lng, zoom);
    const near = groups.find((group) => Math.hypot(group.x - x, group.y - y) < spacing);
    if (near) {
      near.pins.push(pin);
      near.bottles += pin.bottles;
    } else {
      groups.push({ id: pin.id, lat: pin.lat, lng: pin.lng, bottles: pin.bottles, pins: [pin], x, y });
    }
  }
  return groups.map(({ id, lat, lng, bottles, pins: members }) => ({ id, lat, lng, bottles, pins: members }));
}

/** The box that holds every pin, as [[west, south], [east, north]]; null when there are none. */
export function pinBounds(pins: readonly Pick<MapPin, "lat" | "lng">[]): [[number, number], [number, number]] | null {
  if (pins.length === 0) return null;
  const lats = pins.map((pin) => pin.lat);
  const lngs = pins.map((pin) => pin.lng);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/** "1 bottle", "23 bottles". */
export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** What a mark says to a screen reader: "Barolo: 3 bottles of 2 wines", or "3 places: 7 bottles" for a merged one. */
export function groupLabel(group: PinGroup): string {
  if (group.pins.length > 1) return `${countOf(group.pins.length, "place")}: ${countOf(group.bottles, "bottle")}`;
  const [pin] = group.pins;
  return `${pin.name}: ${countOf(pin.bottles, "bottle")} of ${countOf(pin.wines.length, "wine")}`;
}

type Query = Record<string, string | string[] | undefined>;

/** What to show, from the page address (`/map?show=all`). Anything odd is the cellar. */
export function parseMapScope(query: Query): MapScope {
  const value = Array.isArray(query.show) ? query.show[0] : query.show;
  return value === "all" ? "all" : DEFAULT_MAP_SCOPE;
}

/** The address query for a scope: "" for the cellar, "?show=all" for everything. */
export function mapScopeQuery(scope: MapScope): string {
  return scope === "all" ? "?show=all" : "";
}
