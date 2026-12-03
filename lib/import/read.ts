import type { WineColour, WineDetails } from "@/lib/ai/types";
import { parseCsvRows } from "@/lib/log/export";
import { describeWine } from "@/lib/wines/describe";
import { parseWineDetails } from "@/lib/wines/details";
import { normaliseForMatch, wineIdentityKey } from "@/lib/wines/identity";
import { MAX_CELLAR_QUANTITY } from "@/lib/wines/quantity";

/**
 * Reads a cellar exported from another app (CellarTracker, InVintory) as CSV
 * and turns it into wines and bottle counts, without saving anything. The
 * column mapping is written out in docs/IMPORT.md; keep the two in step.
 *
 * Only bottles in the cellar are read: nothing here marks a bottle as drunk.
 *
 * No Node imports and no database here, so the screen can share the types.
 */

export const IMPORT_SOURCES = ["cellartracker", "invintory", "other"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/** How each app is named on screen. */
export const SOURCE_NAMES: Record<ImportSource, string> = {
  cellartracker: "CellarTracker",
  invintory: "InVintory",
  other: "another app",
};

/** The most text one file may hold (characters), and the most bottles. */
export const MAX_IMPORT_CHARACTERS = 2_000_000;
export const MAX_IMPORT_BOTTLES = 5000;

/** What a column of the file is read as. */
export type ImportField =
  | "producer"
  | "name"
  | "vintage"
  | "quantity"
  | "appellation"
  | "region"
  | "country"
  | "grapes"
  | "colour"
  | "type"
  | "category"
  | "designation"
  | "vineyard";

/**
 * The headings each field is looked for under, most trusted first. Headings
 * are compared without case, spaces or punctuation ("Wine Name" is "winename").
 */
const HEADINGS: Record<ImportSource, Record<ImportField, readonly string[]>> = {
  cellartracker: {
    producer: ["producer"],
    name: ["wine"],
    vintage: ["vintage"],
    quantity: ["quantity"],
    appellation: ["appellation"],
    region: ["region"],
    country: ["country"],
    grapes: ["varietal", "mastervarietal"],
    colour: ["color"],
    type: ["type"],
    category: ["category"],
    designation: ["designation"],
    vineyard: ["vineyard"],
  },
  invintory: {
    producer: ["producer", "winery", "producername"],
    name: ["winename", "wine", "name", "label"],
    vintage: ["vintage", "year"],
    quantity: ["quantity", "qty", "bottles", "count"],
    appellation: ["appellation", "subregion"],
    region: ["region"],
    country: ["country"],
    grapes: ["grapes", "grape", "varietal", "varietals", "variety", "grapevarieties", "grapevariety"],
    colour: ["color", "colour"],
    type: ["winetype", "type"],
    category: ["style", "category"],
    designation: ["designation", "cuvee"],
    vineyard: ["vineyard"],
  },
  // A spreadsheet from anywhere else is read by the same loose headings.
  other: {
    producer: ["producer", "winery", "producername", "domaine", "estate"],
    name: ["winename", "wine", "name", "label", "cuvee"],
    vintage: ["vintage", "year"],
    quantity: ["quantity", "qty", "bottles", "count"],
    appellation: ["appellation", "subregion"],
    region: ["region"],
    country: ["country"],
    grapes: ["grapes", "grape", "varietal", "varietals", "variety", "grapevarieties", "grapevariety"],
    colour: ["color", "colour"],
    type: ["winetype", "type"],
    category: ["style", "category"],
    designation: ["designation"],
    vineyard: ["vineyard"],
  },
};

const headingKey = (heading: string) => normaliseForMatch(heading).replaceAll(" ", "");

/** Which app wrote a file with these headings. */
export function detectSource(headings: readonly string[]): ImportSource {
  const keys = new Set(headings.map(headingKey));
  const has = (...names: string[]) => names.some((name) => keys.has(name));
  if (has("iwine") || (has("wine") && has("locale", "mastervarietal", "sortproducer"))) return "cellartracker";
  if (has("winename", "storagename", "bottlecode", "marketprice", "drinkwindow")) return "invintory";
  return "other";
}

/** One wine from the file, with how many bottles of it the file holds. */
export type ImportedWine = {
  wine: WineDetails;
  /** "Producer Name 2019", for lists. */
  label: string;
  quantity: number;
  /** The rows of the file this wine came from; the heading is row 1. */
  rows: number[];
};

/** A row that was left out, and why. */
export type SkippedRow = { row: number; label: string; reason: string };

export type ReadImport =
  | {
      ok: true;
      source: ImportSource;
      /** Which heading of the file each field was read from. */
      columns: { field: ImportField; heading: string }[];
      wines: ImportedWine[];
      skipped: SkippedRow[];
      bottles: number;
    }
  | { ok: false; error: string };

const UNKNOWN = /^(unknown|n\/?a|none|-+)$/i;
/** Trimmed text, or null for an empty field and the words apps write for "not known". */
const known = (text: string | undefined): string | null => {
  const trimmed = (text ?? "").replace(/\s+/g, " ").trim();
  return trimmed === "" || UNKNOWN.test(trimmed) ? null : trimmed;
};

/** CellarTracker writes a non-vintage wine as the year 1001. */
const NON_VINTAGE = /^(nv|n\.v\.|non[- ]?vintage|1001|0)$/i;

function readVintage(text: string | null): { vintage: number | null } | { error: string } {
  if (text === null || NON_VINTAGE.test(text)) return { vintage: null };
  return /^\d{4}$/.test(text) ? { vintage: Number(text) } : { error: "The vintage is not a year." };
}

function readQuantity(text: string | null): { quantity: number } | { error: string } {
  if (text === null) return { quantity: 1 };
  if (!/^\d{1,6}$/.test(text)) return { error: "The number of bottles is not a whole number." };
  const quantity = Number(text);
  if (quantity === 0) return { error: "No bottles of it in the cellar." };
  if (quantity > MAX_CELLAR_QUANTITY) return { error: `More than ${MAX_CELLAR_QUANTITY} bottles on one row.` };
  return { quantity };
}

/** "Red", "White - Sparkling", "Rosé", "Sweet/Dessert": the colour and the style in an app's own words. */
function readColourAndStyle(texts: readonly (string | null)[]): { colour: WineColour | null; style: string | null } {
  const words = normaliseForMatch(texts.filter(Boolean).join(" "));
  const has = (pattern: RegExp) => pattern.test(words);
  const colour: WineColour | null = has(/\bred\b/)
    ? "red"
    : has(/\bwhite\b/)
      ? "white"
      : has(/\bros[e]?\b|\bpink\b/)
        ? "rose"
        : has(/\borange\b/)
          ? "orange"
          : null;
  const style = has(/\bsparkling\b|\bchampagne\b/)
    ? "sparkling"
    : has(/\bfortified\b|\bport\b|\bsherry\b/)
      ? "fortified"
      : has(/\bsweet\b|\bdessert\b/)
        ? "sweet"
        : has(/\boff dry\b/)
          ? "off-dry"
          : has(/\bdry\b|\bstill\b/)
            ? "still"
            : null;
  return { colour, style };
}

/** "Syrah, Grenache" or "Syrah; Grenache". A blend's name ("Red Bordeaux Blend") is not a grape. */
function readGrapes(text: string | null): string[] {
  if (text === null) return [];
  return text
    .split(/[,;/|]/)
    .map((grape) => grape.trim())
    .filter((grape) => grape !== "" && !/\bblend\b/i.test(grape) && !UNKNOWN.test(grape));
}

/**
 * Apps often write the producer at the front of the wine's name
 * ("Tenuta Collalba Riserva"); Cloud Wine keeps the two apart.
 */
function nameWithoutProducer(name: string, producer: string): string {
  const words = name.split(" ");
  const producerWords = normaliseForMatch(producer).split(" ").filter(Boolean);
  let taken = 0;
  let matched = 0;
  // Walk the name's words while, normalised, they spell out the producer.
  while (taken < words.length && matched < producerWords.length) {
    const parts = normaliseForMatch(words[taken]).split(" ").filter(Boolean);
    if (parts.some((part, index) => producerWords[matched + index] !== part)) break;
    matched += parts.length;
    taken++;
  }
  if (matched !== producerWords.length) return name;
  return words.slice(taken).join(" ").replace(/^[\s,:–—-]+/, "").trim();
}

function separatorOf(text: string): "," | ";" | "\t" {
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const count = (separator: string) => firstLine.split(separator).length - 1;
  if (count("\t") > count(",") && count("\t") >= count(";")) return "\t";
  return count(";") > count(",") ? ";" : ",";
}

export type ReadImportOptions = {
  /** The latest vintage accepted is this year plus one. Defaults to the current year. */
  currentYear?: number;
};

/** Reads the text of an exported file. Rows of the same wine become one wine with their bottles added up. */
export function readImport(text: string, options: ReadImportOptions = {}): ReadImport {
  if (text.length > MAX_IMPORT_CHARACTERS) {
    return { ok: false, error: "This file is too big to bring in at once. Split it and bring in each part." };
  }
  const rows = parseCsvRows(text, separatorOf(text));
  if (!rows) return { ok: false, error: "A quoted field in this file is never closed." };
  const [heading, ...lines] = rows;
  if (!heading || lines.length === 0) return { ok: false, error: "There are no bottles in this file." };

  const keys = heading.map(headingKey);
  if (["bottleid", "wineid", "addedat"].every((key) => keys.includes(key))) {
    return { ok: false, error: "This is a Cloud Wine log. Bringing one back in is not possible yet." };
  }

  const source = detectSource(heading);
  const at = {} as Partial<Record<ImportField, number>>;
  for (const [field, names] of Object.entries(HEADINGS[source]) as [ImportField, readonly string[]][]) {
    const taken = new Set(Object.values(at));
    const index = names.map((name) => keys.indexOf(name)).find((found) => found >= 0 && !taken.has(found));
    if (index !== undefined) at[field] = index;
  }
  if (at.producer === undefined && at.name === undefined) {
    return { ok: false, error: "This does not look like a cellar: there is no column for the producer or the wine." };
  }
  if (at.producer === undefined) return { ok: false, error: "There is no column for the producer in this file." };
  if (at.name === undefined) return { ok: false, error: "There is no column for the wine's name in this file." };
  if (at.vintage === undefined) return { ok: false, error: "There is no column for the vintage in this file." };

  const columns = (Object.entries(at) as [ImportField, number][])
    .sort((a, b) => a[1] - b[1])
    .map(([field, index]) => ({ field, heading: heading[index].trim() }));

  const byKey = new Map<string, ImportedWine>();
  const skipped: SkippedRow[] = [];
  let bottles = 0;

  for (const [index, line] of lines.entries()) {
    const row = index + 2;
    const field = (name: ImportField) => (at[name] === undefined ? null : known(line[at[name]]));
    if (line.every((value) => value.trim() === "")) continue;

    const producer = field("producer");
    const title = field("name");
    const label =
      [producer, producer && title ? nameWithoutProducer(title, producer) : title, field("vintage")].filter(Boolean).join(" ") ||
      "A row with no wine";
    const skip = (reason: string) => skipped.push({ row, label, reason });

    if (!producer) {
      skip("There is no producer.");
      continue;
    }
    const name =
      nameWithoutProducer(title ?? "", producer) ||
      field("designation") ||
      field("vineyard") ||
      field("appellation") ||
      field("grapes");
    if (!name) {
      skip("There is no name for the wine.");
      continue;
    }
    const vintage = readVintage(field("vintage"));
    if ("error" in vintage) {
      skip(vintage.error);
      continue;
    }
    const quantity = readQuantity(field("quantity"));
    if ("error" in quantity) {
      skip(quantity.error);
      continue;
    }

    const parsed = parseWineDetails(
      {
        producer,
        name,
        vintage: vintage.vintage,
        appellation: field("appellation"),
        region: field("region"),
        country: field("country"),
        grapes: readGrapes(field("grapes")),
        ...readColourAndStyle([field("colour"), field("type"), field("category")]),
      },
      options,
    );
    if (!parsed.ok) {
      const [wrong, message] = Object.entries(parsed.errors)[0];
      skip(wrong === "vintage" ? message : `The ${wrong} cannot be read: ${message}`);
      continue;
    }

    bottles += quantity.quantity;
    const key = wineIdentityKey(parsed.wine);
    const seen = byKey.get(key);
    if (seen) {
      seen.quantity += quantity.quantity;
      seen.rows.push(row);
    } else {
      byKey.set(key, { wine: parsed.wine, label: describeWine(parsed.wine), quantity: quantity.quantity, rows: [row] });
    }
  }

  if (bottles > MAX_IMPORT_BOTTLES) {
    return {
      ok: false,
      error: `This file holds more than ${MAX_IMPORT_BOTTLES.toLocaleString("en")} bottles. Split it and bring in each part.`,
    };
  }
  return { ok: true, source, columns, wines: [...byKey.values()], skipped, bottles };
}

/**
 * The text of a file from its bytes. Exports are UTF-8 or, from older Windows
 * software, Windows-1252; reading the second as the first would garble accents.
 */
export function decodeImportBytes(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
