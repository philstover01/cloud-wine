import { WINE_COLOURS, type WineColour } from "@/lib/ai/types";
import type { LogEntry } from "./log";

/**
 * The log as a file, and back again. Two formats, holding the same thing: one
 * line per bottle ever logged, with its wine.
 *
 * - CSV for spreadsheets: RFC 4180 (commas, CRLF line ends, fields quoted where
 *   they hold a comma, a quote or a line break), UTF-8.
 * - JSON for programs: `{ format, version, exported_at, bottles: [...] }`.
 *
 * Both use the column names below. Times are ISO 8601 in UTC, as stored.
 * Reading a file back gives the entries that were written; in CSV a text that
 * is empty and one that is missing are the same thing (an empty field).
 *
 * No Node imports here.
 */

export const EXPORT_COLUMNS = [
  "bottle_id",
  "wine_id",
  "producer",
  "name",
  "vintage",
  "appellation",
  "region",
  "country",
  "grapes",
  "color",
  "style",
  "status",
  "added_at",
  "consumed_at",
  "rating",
  "note",
  "paid",
  "estimate_low",
  "estimate_high",
  "place",
] as const;
/** Columns added later: a file without them (made by an older Cloud Wine) is still read. */
const LATER_COLUMNS: readonly ExportColumn[] = ["paid", "estimate_low", "estimate_high", "place"];
export type ExportColumn = (typeof EXPORT_COLUMNS)[number];

export const EXPORT_FORMAT = "cloud-wine-log";
export const EXPORT_VERSION = 1;

/** One bottle as an export holds it. */
export type ExportRecord = {
  bottle_id: number;
  wine_id: number;
  producer: string;
  name: string;
  /** Null means non-vintage. */
  vintage: number | null;
  appellation: string | null;
  region: string | null;
  country: string | null;
  grapes: string[];
  /** Files made before the app took American spelling call this "colour"; both are read. */
  color: WineColour | null;
  style: string | null;
  status: "in_cellar" | "consumed";
  added_at: string;
  consumed_at: string | null;
  rating: number | null;
  note: string | null;
  /** What was paid for the bottle, in US dollars ("24.5"); null when not noted. */
  paid: number | null;
  /** The wine's estimated retail price per bottle in whole US dollars, from its newest research; null when there is none. An estimate, not an appraisal. */
  estimate_low: number | null;
  estimate_high: number | null;
  /** Where the bottle sits in the cabinet, in words; null when it has no place, or was opened. */
  place: string | null;
};

export type JsonExport = {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  /** When the file was made. ISO 8601, UTC. */
  exported_at: string;
  bottles: ExportRecord[];
};

export type ParsedExport = { ok: true; entries: LogEntry[] } | { ok: false; error: string };

const toRecord = (entry: LogEntry): ExportRecord => ({
  bottle_id: entry.bottleId,
  wine_id: entry.wineId,
  producer: entry.producer,
  name: entry.name,
  vintage: entry.vintage,
  appellation: entry.appellation,
  region: entry.region,
  country: entry.country,
  grapes: [...entry.grapes],
  color: entry.colour,
  style: entry.style,
  status: entry.inCellar ? "in_cellar" : "consumed",
  added_at: entry.addedAt,
  consumed_at: entry.consumedAt,
  rating: entry.rating,
  note: entry.note,
  paid: entry.paidCents === undefined ? null : entry.paidCents / 100,
  estimate_low: entry.estimate?.low ?? null,
  estimate_high: entry.estimate?.high ?? null,
  place: entry.place ?? null,
});

const fromRecord = (record: ExportRecord): LogEntry => ({
  bottleId: record.bottle_id,
  wineId: record.wine_id,
  producer: record.producer,
  name: record.name,
  vintage: record.vintage,
  appellation: record.appellation,
  region: record.region,
  country: record.country,
  grapes: [...record.grapes],
  colour: record.color,
  style: record.style,
  inCellar: record.status === "in_cellar",
  addedAt: record.added_at,
  consumedAt: record.consumed_at,
  rating: record.rating,
  note: record.note,
  ...(record.paid === null || record.paid === undefined ? {} : { paidCents: Math.round(record.paid * 100) }),
  ...(record.estimate_low === null || record.estimate_low === undefined || record.estimate_high === null || record.estimate_high === undefined
    ? {}
    : { estimate: { low: record.estimate_low, high: record.estimate_high } }),
  ...(record.place ? { place: record.place } : {}),
});

// ---------------------------------------------------------------- JSON

/** The log as a JSON file. */
export function logToJson(entries: readonly LogEntry[], exportedAt: Date = new Date()): string {
  const file: JsonExport = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: exportedAt.toISOString(),
    bottles: entries.map(toRecord),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isWholeNumber = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
const isTime = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));

/** The older name for the color column, still read from files made before it was renamed. */
const OLD_COLOR_COLUMN = "colour";
const colorOf = (record: Record<string, unknown>): unknown => (record.color !== undefined ? record.color : record[OLD_COLOR_COLUMN]);

/** Says what is wrong with a record, or null when it can be read. */
function recordFault(record: unknown): string | null {
  if (!isObject(record)) return "is not an object";
  const r = record;
  const color = colorOf(r);
  if (!isWholeNumber(r.bottle_id) || r.bottle_id < 1) return "has no bottle_id";
  if (!isWholeNumber(r.wine_id) || r.wine_id < 1) return "has no wine_id";
  if (typeof r.producer !== "string") return "has no producer";
  if (typeof r.name !== "string") return "has no name";
  if (r.vintage !== null && !isWholeNumber(r.vintage)) return "has a vintage that is not a year";
  for (const column of ["appellation", "region", "country", "style", "note"] as const) {
    if (!isTextOrNull(r[column])) return `has ${column} that is not text`;
  }
  if (!Array.isArray(r.grapes) || !r.grapes.every((grape) => typeof grape === "string")) return "has grapes that are not a list of names";
  if (color !== null && !(WINE_COLOURS as readonly unknown[]).includes(color)) return "has a color that is not red, white, rose or orange";
  if (r.status !== "in_cellar" && r.status !== "consumed") return "has a status that is not in_cellar or consumed";
  if (!isTime(r.added_at)) return "has no added_at time";
  if (r.consumed_at !== null && !isTime(r.consumed_at)) return "has a consumed_at that is not a time";
  if (r.rating !== null && !(isWholeNumber(r.rating) && r.rating >= 1 && r.rating <= 5)) return "has a rating that is not 1 to 5";
  // Left out by files from before these columns were added.
  if (r.paid !== undefined && r.paid !== null && !(typeof r.paid === "number" && Number.isFinite(r.paid) && r.paid >= 0)) return "has a paid amount that is not a price";
  for (const column of ["estimate_low", "estimate_high"] as const) {
    if (r[column] !== undefined && r[column] !== null && !(isWholeNumber(r[column]) && (r[column] as number) >= 0)) return `has ${column} that is not a price`;
  }
  if (r.place !== undefined && !isTextOrNull(r.place)) return "has place that is not text";
  if ((r.estimate_low ?? null) === null !== ((r.estimate_high ?? null) === null)) return "has only one end of the estimate";
  return null;
}

function readRecords(records: readonly unknown[], lineOf: (index: number) => string): ParsedExport {
  const entries: LogEntry[] = [];
  for (const [index, record] of records.entries()) {
    const fault = recordFault(record);
    if (fault) return { ok: false, error: `${lineOf(index)} ${fault}.` };
    entries.push(fromRecord({ ...(record as ExportRecord), color: colorOf(record as Record<string, unknown>) as WineColour | null }));
  }
  return { ok: true, entries };
}

/** Reads a JSON export back into log entries. */
export function parseJsonExport(text: string): ParsedExport {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { ok: false, error: "This is not a JSON file." };
  }
  if (!isObject(file) || file.format !== EXPORT_FORMAT || !Array.isArray(file.bottles)) {
    return { ok: false, error: "This is not a Cloud Wine log." };
  }
  if (file.version !== EXPORT_VERSION) return { ok: false, error: "This log was made by a newer Cloud Wine." };
  return readRecords(file.bottles, (index) => `Bottle ${index + 1}`);
}

// ----------------------------------------------------------------- CSV

/** Grapes share one field: "Grenache; Syrah". */
const GRAPE_SEPARATOR = "; ";

const cell = (value: string | number | null): string => {
  const text = value === null ? "" : String(value);
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text;
};

/** The log as a CSV file: a heading line, then one line per bottle. */
export function logToCsv(entries: readonly LogEntry[]): string {
  const lines = [EXPORT_COLUMNS.join(",")];
  for (const entry of entries) {
    const record = toRecord(entry);
    lines.push(
      EXPORT_COLUMNS.map((column) =>
        cell(
          column === "grapes"
            ? record.grapes.join(GRAPE_SEPARATOR)
            : column === "paid" && record.paid !== null
              ? record.paid.toFixed(2)
              : record[column],
        ),
      ).join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Splits CSV text into rows of fields (RFC 4180). Null when a quote is never
 * closed. Files from other apps may separate fields with a tab or a semicolon.
 */
export function parseCsvRows(text: string, separator: "," | ";" | "\t" = ","): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  // True once the current row has anything in it, so a last line with no line end still counts.
  let started = false;
  const source = text.startsWith("﻿") ? text.slice(1) : text;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
      continue;
    }
    if (char === '"' && field === "") {
      quoted = true;
      started = true;
    } else if (char === separator) {
      row.push(field);
      field = "";
      started = true;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      if (started || field !== "") {
        row.push(field);
        rows.push(row);
      }
      row = [];
      field = "";
      started = false;
    } else {
      field += char;
    }
  }
  if (quoted) return null;
  if (started || field !== "") {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const textOrNull = (field: string): string | null => (field === "" ? null : field);
const numberOrNull = (field: string): number | null | undefined => {
  if (field.trim() === "") return null;
  return /^-?\d+$/.test(field.trim()) ? Number(field.trim()) : undefined;
};

/** A field that could not be read becomes NaN, so the record is refused rather than taken as left out. */
const refuseUnread = (value: number | null | undefined): number | null => (value === undefined ? Number.NaN : value);

/** "24.50" as 24.5; empty as null; anything else as undefined (not a price). */
const amountOrNull = (field: string): number | null | undefined => {
  if (field.trim() === "") return null;
  return /^\d+(\.\d{1,2})?$/.test(field.trim()) ? Number(field.trim()) : undefined;
};

/**
 * Reads a CSV export back into log entries. The columns may come in any
 * order; all must be there except the ones added later (paid, the estimate and the place).
 */
export function parseCsvExport(text: string): ParsedExport {
  const rows = parseCsvRows(text);
  if (!rows) return { ok: false, error: "A quoted field in this file is never closed." };
  const [heading, ...lines] = rows;
  if (!heading) return { ok: false, error: "This file is empty." };
  const columns = heading.map((name) => name.trim().toLowerCase()).map((name) => (name === OLD_COLOR_COLUMN ? "color" : name));
  const missing = EXPORT_COLUMNS.filter((column) => !columns.includes(column) && !LATER_COLUMNS.includes(column));
  if (missing.length > 0) return { ok: false, error: `This is not a Cloud Wine log: there is no ${missing.join(", ")} column.` };
  const at = Object.fromEntries(EXPORT_COLUMNS.map((column) => [column, columns.indexOf(column)])) as Record<ExportColumn, number>;

  const records = lines.map((line): unknown => {
    const field = (column: ExportColumn) => (at[column] < 0 ? "" : (line[at[column]] ?? ""));
    return {
      bottle_id: numberOrNull(field("bottle_id")),
      wine_id: numberOrNull(field("wine_id")),
      producer: field("producer"),
      name: field("name"),
      vintage: numberOrNull(field("vintage")),
      appellation: textOrNull(field("appellation")),
      region: textOrNull(field("region")),
      country: textOrNull(field("country")),
      grapes: field("grapes")
        .split(";")
        .map((grape) => grape.trim())
        .filter(Boolean),
      color: textOrNull(field("color").trim().toLowerCase()),
      style: textOrNull(field("style")),
      status: field("status").trim().toLowerCase(),
      added_at: field("added_at").trim(),
      consumed_at: textOrNull(field("consumed_at").trim()),
      rating: numberOrNull(field("rating")),
      note: textOrNull(field("note")),
      paid: refuseUnread(amountOrNull(field("paid"))),
      estimate_low: refuseUnread(numberOrNull(field("estimate_low"))),
      estimate_high: refuseUnread(numberOrNull(field("estimate_high"))),
      place: textOrNull(field("place")),
    };
  });
  // Line 1 is the heading.
  return readRecords(records, (index) => `Line ${index + 2}`);
}

/** "cloud-wine-log-2026-12-02.csv", by the day where the app runs. */
export function exportFilename(format: "csv" | "json", day: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `cloud-wine-log-${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}.${format}`;
}
