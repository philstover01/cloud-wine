/**
 * Finds the point on the map for a wine's place, from the bundled table in
 * `table.ts`. Pure: no database, no network, so a screen may import it too.
 *
 * The appellation is tried first, then the sub-region, then the region: the
 * map pins a wine at the most specific rung the table knows. A country alone
 * is never given a point: a pin in the middle of France says nothing about a
 * wine.
 */
import { normaliseForMatch } from "@/lib/wines/identity";
import { AREA_POINTS, PLACES, type PlaceEntry } from "./table";

export type Coordinates = { lat: number; lng: number };

export type Origin = Coordinates & {
  /** The table's name for the place, for example "Sta. Rita Hills". */
  name: string;
  country: string;
  /** Which of the wine's fields found it. */
  matched: PlaceField;
};

/** The fields of a wine that name a place the table may have, most specific first. */
export const PLACE_FIELDS = ["appellation", "subRegion", "region"] as const;
export type PlaceField = (typeof PLACE_FIELDS)[number];

export type Place = {
  appellation?: string | null;
  subRegion?: string | null;
  region?: string | null;
  country?: string | null;
};

/** The countries in the table, each with the other ways a label or a person writes it. */
export const COUNTRY_NAMES: Readonly<Record<string, readonly string[]>> = {
  Argentina: [],
  Australia: [],
  Austria: ["Österreich"],
  Canada: [],
  Chile: [],
  Croatia: ["Hrvatska"],
  France: [],
  Georgia: [],
  Germany: ["Deutschland"],
  Greece: ["Hellas"],
  Hungary: ["Magyarország"],
  Italy: ["Italia"],
  Lebanon: ["Liban"],
  Mexico: ["México"],
  "New Zealand": ["NZ", "Aotearoa"],
  Portugal: [],
  Slovenia: ["Slovenija"],
  "South Africa": ["RSA"],
  Spain: ["España"],
  Switzerland: ["Suisse", "Schweiz"],
  "United Kingdom": ["UK", "England", "Great Britain", "Britain", "Wales"],
  "United States": ["USA", "US", "U.S.A.", "U.S.", "United States of America", "America"],
  Uruguay: [],
};

// Short forms a label uses: "Sta. Rita Hills", "St-Julien", "Mt. Veeder".
const SHORT_FORMS: Readonly<Record<string, string>> = { sta: "santa", st: "saint", ste: "sainte", mt: "mount" };

// The words a label wraps around the place: "Appellation Sancerre Contrôlée", "Barolo DOCG".
const DESIGNATION_PHRASES = [
  /\bappellation( d ?origine)?\b/g,
  /\b(controlee|protegee)\b/g,
  /\bdenominazione di origine( controllata)?( e garantita)?\b/g,
  /\bdenominacion de origen( calificada)?\b/g,
  /\b(aoc|aop|ac|doc|docg|do|doca|dop|igt|igp|ava|vqa)\b/g,
];

// Tiers within a place, dropped only when the name as written has no row of its own. Quality words
// go first ("Chianti Classico Riserva" is Chianti Classico), then the ones that can be part of a
// place's name: "Gevrey-Chambertin 1er Cru", "Soave Classico", "Mâcon-Villages".
const TIER_PHRASES = [
  /\b(riserva|superiore)\b/g,
  /\b(riserva|superiore|premier cru|1er cru|grand cru|classico|villages)\b/g,
];

/** "Sta. Rita Hills AVA" and "Santa Rita Hills" both become "santaritahills". */
function placeKey(text: string, withoutTiers?: RegExp): string {
  let words = normaliseForMatch(text.replace(/['’]/g, ""));
  for (const phrase of DESIGNATION_PHRASES) words = words.replace(phrase, " ");
  if (withoutTiers) words = words.replace(withoutTiers, " ");
  return words
    .split(" ")
    .filter(Boolean)
    .map((word) => SHORT_FORMS[word] ?? word)
    .join("");
}

const entriesByKey = new Map<string, PlaceEntry[]>();
const entryByName = new Map<string, PlaceEntry>();
for (const entry of PLACES) {
  entryByName.set(`${entry.country}|${entry.name}`, entry);
  for (const key of new Set([entry.name, ...entry.aliases].map((n) => placeKey(n)))) {
    const sameKey = entriesByKey.get(key) ?? [];
    sameKey.push(entry);
    entriesByKey.set(key, sameKey);
  }
}

/** The place's parents, its country's top rung first, ending with the place itself. */
export function placeChain(entry: PlaceEntry): PlaceEntry[] {
  const chain: PlaceEntry[] = [entry];
  let parent = entry.parent;
  while (parent) {
    const next = entryByName.get(`${entry.country}|${parent}`);
    if (!next || chain.includes(next)) break;
    chain.unshift(next);
    parent = next.parent;
  }
  return chain;
}

/** The table's place for a name as a wine writes it, in the wine's country when it names one the table knows. */
export function findPlace(text: string | null | undefined, country?: string | null): PlaceEntry | null {
  const trimmed = text?.trim();
  return trimmed ? (findEntry(trimmed, knownCountry(country)) ?? null) : null;
}

const countryByKey = new Map<string, string>();
for (const [country, others] of Object.entries(COUNTRY_NAMES)) {
  for (const name of [country, ...others]) countryByKey.set(placeKey(name), country);
}

/** The table's name for a country ("USA" gives "United States"), or null when it is not one the table knows. */
export function knownCountry(country: string | null | undefined): string | null {
  return (country && countryByKey.get(placeKey(country))) || null;
}

function findEntry(text: string, country: string | null): PlaceEntry | undefined {
  // The whole text first, then each part of "Oakville, Napa Valley"; exact names before tiers are dropped.
  const parts = [text, ...text.split(/[,;/()]/)].map((part) => part.trim()).filter(Boolean);
  for (const withoutTiers of [undefined, ...TIER_PHRASES]) {
    for (const part of new Set(parts)) {
      const key = placeKey(part, withoutTiers);
      if (!key) continue;
      const found = (entriesByKey.get(key) ?? []).find((entry) => !country || entry.country === country);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * The point for a wine's place, or null when the table does not have it.
 *
 * When the wine names a country the table knows, only places in that country
 * count, so a "Champagne" from elsewhere is not pinned to France. A country the
 * table does not know, or none, is ignored.
 */
export function lookupOrigin(place: Place): Origin | null {
  const country = knownCountry(place.country);
  for (const matched of PLACE_FIELDS) {
    const text = place[matched]?.trim();
    if (!text) continue;
    const entry = findEntry(text, country);
    if (entry) return { name: entry.name, country: entry.country, lat: entry.lat, lng: entry.lng, matched };
  }
  return null;
}

// States and other areas as wide as one, as an appellation or region may name them. Countries are in COUNTRY_NAMES.
export const WIDE_AREAS = [
  "California",
  "Oregon",
  "Washington",
  "Washington State",
  "New York",
  "New York State",
  "Virginia",
  "Texas",
  "Michigan",
  "Idaho",
  "Arizona",
  "New Mexico",
  "Colorado",
  "Pennsylvania",
  "Ohio",
  "Missouri",
  "North Carolina",
  "American",
  "British Columbia",
  "Ontario",
  "South Australia",
  "Western Australia",
  "New South Wales",
  "Victoria",
  "South Eastern Australia",
  "Western Cape",
  "Vin de France",
];
const wideAreaKeys = new Set(WIDE_AREAS.map((name) => placeKey(name)));

// The name a wide area goes by on the map, where it differs from how a wine may write it.
const AREA_NAMES: Readonly<Record<string, string>> = {
  "Washington State": "Washington",
  "New York State": "New York",
  American: "United States",
  "Vin de France": "France",
};
const areaNameByKey = new Map(WIDE_AREAS.map((name) => [placeKey(name), AREA_NAMES[name] ?? name]));

/**
 * True when the narrowest place a wine names is a whole state or a whole
 * country: "California", "Vin de France", or a country and nothing else. The
 * middle of such an area says nothing about the wine, so a researched point
 * for it is taken only when it is the producer's or a smaller wine region's
 * (`place.ts`). False when the wine names no place at all.
 */
export function isWholeArea(place: Place): boolean {
  const narrowest = place.appellation?.trim() || place.subRegion?.trim() || place.region?.trim();
  if (!narrowest) return Boolean(place.country?.trim());
  const key = placeKey(narrowest);
  return wideAreaKeys.has(key) || countryByKey.has(key);
}

/**
 * True when the label's own place is a whole state, an area as wide as one, or
 * a country: the appellation or region says "California", "Vin de France" or
 * "Italy". Such a wine usually blends several areas, so nothing narrower is
 * ever filled in for it. Unlike `isWholeArea`, a wine that names only its
 * country (in the country field) and nothing else is not labeled broadly: its
 * place is simply not known yet.
 */
export function isBroadlyLabeled(place: Place): boolean {
  const narrowest = place.appellation?.trim() || place.subRegion?.trim() || place.region?.trim();
  if (!narrowest) return false;
  const key = placeKey(narrowest);
  return wideAreaKeys.has(key) || countryByKey.has(key);
}

/**
 * The one point every wine of a whole state or country shares on the map, with
 * the area's name: two wines that are simply "California" are one place there,
 * whatever point each wine has of its own. Null when the wine's place is not a
 * whole area (`isWholeArea`), or is one `AREA_POINTS` has no point for.
 */
export function wholeAreaOrigin(place: Place): (Coordinates & { name: string }) | null {
  if (!isWholeArea(place)) return null;
  const narrowest = place.appellation?.trim() || place.subRegion?.trim() || place.region?.trim() || place.country?.trim() || "";
  const key = placeKey(narrowest);
  const name = areaNameByKey.get(key) ?? countryByKey.get(key);
  const point = name ? AREA_POINTS[name] : undefined;
  return name && point ? { name, lat: point[0], lng: point[1] } : null;
}

/**
 * For a wine of a whole state or country, the first area its grapes come
 * from that the table knows, in the wine's country: the map shows the wine
 * there rather than at the middle of the state. Null when none is known.
 */
export function grapeAreaOrigin(
  place: Place,
  areas: readonly { area: string }[] | null | undefined,
): (Coordinates & { name: string }) | null {
  if (!isWholeArea(place)) return null;
  for (const { area } of areas ?? []) {
    const entry = findPlace(area, place.country);
    if (entry) return { name: entry.name, lat: entry.lat, lng: entry.lng };
  }
  return null;
}

/** True for a point that can go on a map. */
export function isValidCoordinates(value: { lat: unknown; lng: unknown } | null | undefined): value is Coordinates {
  if (!value) return false;
  const { lat, lng } = value;
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

/** True when two sets of details name the same place, however it is spelled. */
export function samePlace(a: Place, b: Place): boolean {
  return (["appellation", "subRegion", "region", "country"] as const).every(
    (field) => normaliseForMatch(a[field] ?? "") === normaliseForMatch(b[field] ?? ""),
  );
}
