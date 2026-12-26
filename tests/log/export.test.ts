// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addBottle, createWine, updateBottle } from "@/lib/db";
import {
  EXPORT_COLUMNS,
  exportFilename,
  logToCsv,
  logToJson,
  parseCsvExport,
  parseCsvRows,
  parseJsonExport,
} from "@/lib/log/export";
import type { LogEntry } from "@/lib/log/log";
import { logBottles, logEntries } from "@/lib/log/read";
import { type TempDatabase, openTempDatabase } from "../db/helpers";
import { SAMPLE_LOG, entry } from "./sample";

/** Text that is awkward in a CSV file. Original sample data. */
const AWKWARD: LogEntry[] = [
  entry({ bottleId: 21, wineId: 11, producer: 'Domaine "Les Trois Pies"', name: "Rouge, Vieilles Vignes", note: "First line.\nSecond line, with a comma.\r\nAnd a third." }),
  entry({ bottleId: 22, wineId: 12, producer: "Weingut Grünfels", name: "Riesling Spätlese", colour: "white", grapes: ["Riesling"], note: "  kept its spaces  " }),
  entry({ bottleId: 23, wineId: 13, producer: "Ōmori 醸造", name: "山のワイン", colour: "orange", inCellar: false, consumedAt: "2026-11-30T03:15:00.000Z", rating: 1, note: '"' }),
  entry({ bottleId: 24, wineId: 14, producer: "Casa Albarrán", name: "=SUM(A1)", colour: "rose", note: "-5 out of ten, said nobody" }),
];

function expectOk(parsed: ReturnType<typeof parseCsvExport>): LogEntry[] {
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.entries;
}

describe("JSON export", () => {
  it("round-trips: reading the file back gives the entries that were written", () => {
    for (const log of [SAMPLE_LOG, AWKWARD, []]) {
      expect(expectOk(parseJsonExport(logToJson(log)))).toEqual(log);
    }
  });

  it("says what it is, which version, and when it was made", () => {
    const file = JSON.parse(logToJson(SAMPLE_LOG, new Date("2026-12-02T18:30:00.000Z")));
    expect(file).toMatchObject({ format: "cloud-wine-log", version: 1, exported_at: "2026-12-02T18:30:00.000Z" });
    expect(Object.keys(file.bottles[0])).toEqual([...EXPORT_COLUMNS]);
    expect(file.bottles[0]).toMatchObject({ bottle_id: 1, status: "consumed", grapes: ["Grenache"], rating: 4, vintage: 2014 });
    expect(file.bottles[1]).toMatchObject({ status: "in_cellar", consumed_at: null, rating: null });
  });

  it("refuses a file that is not a Cloud Wine log, without throwing", () => {
    expect(parseJsonExport("not json")).toEqual({ ok: false, error: "This is not a JSON file." });
    expect(parseJsonExport("[]")).toEqual({ ok: false, error: "This is not a Cloud Wine log." });
    expect(parseJsonExport('{"format":"something-else","bottles":[]}')).toMatchObject({ ok: false });
    expect(parseJsonExport('{"format":"cloud-wine-log","version":2,"bottles":[]}')).toEqual({
      ok: false,
      error: "This log was made by a newer Cloud Wine.",
    });
  });

  it("says which bottle is wrong", () => {
    const file = JSON.parse(logToJson(SAMPLE_LOG));
    file.bottles[2].rating = 9;
    expect(parseJsonExport(JSON.stringify(file))).toEqual({ ok: false, error: "Bottle 3 has a rating that is not 1 to 5." });
    file.bottles[2] = "oops";
    expect(parseJsonExport(JSON.stringify(file))).toEqual({ ok: false, error: "Bottle 3 is not an object." });
  });
});

describe("CSV export", () => {
  it("round-trips: reading the file back gives the entries that were written", () => {
    for (const log of [SAMPLE_LOG, AWKWARD, []]) {
      expect(expectOk(parseCsvExport(logToCsv(log)))).toEqual(log);
    }
  });

  it("round-trips through a spreadsheet's habits: a byte order mark, bare line feeds, no last line end", () => {
    const csv = logToCsv(SAMPLE_LOG);
    expect(expectOk(parseCsvExport(`﻿${csv}`))).toEqual(SAMPLE_LOG);
    expect(expectOk(parseCsvExport(csv.replaceAll("\r\n", "\n")))).toEqual(SAMPLE_LOG);
    expect(expectOk(parseCsvExport(csv.trimEnd()))).toEqual(SAMPLE_LOG);
  });

  it("has a heading line, then one line per bottle, with CRLF line ends", () => {
    const lines = logToCsv(SAMPLE_LOG).split("\r\n");
    expect(lines[0]).toBe("bottle_id,wine_id,producer,name,vintage,appellation,region,country,grapes,color,style,status,added_at,consumed_at,rating,note,paid,estimate_low,estimate_high,place");
    expect(lines).toHaveLength(SAMPLE_LOG.length + 2);
    expect(lines.at(-1)).toBe("");
    expect(lines[1]).toBe(
      "1,1,Tarn Hollow,Old Vine Grenache,2014,,Barossa,Australia,Grenache,red,,consumed,2026-10-01T12:00:00.000Z,2026-11-20T20:00:00.000Z,4,Opened with the lamb.,,,,",
    );
    // Several grapes share a field; non-vintage is an empty vintage.
    expect(lines[4]).toContain(",Syrah; Viognier,");
    expect(lines[5]).toBe("5,4,Cave Lumière,Brut,,,,France,,white,sparkling,consumed,2026-11-12T12:00:00.000Z,2026-11-28T21:00:00.000Z,,,,,,");
  });

  it("holds each bottle's place, and reads files made before it did", () => {
    const placed = SAMPLE_LOG.map((one) => (one.bottleId === 2 ? { ...one, place: "Left rack, row 3, left side, front" } : one));
    const csv = logToCsv(placed);
    expect(csv.split("\r\n")[2]).toMatch(/,"Left rack, row 3, left side, front"$/);
    expect(expectOk(parseCsvExport(csv))).toEqual(placed);
    expect(expectOk(parseJsonExport(logToJson(placed)))).toEqual(placed);
    const older = logToCsv(SAMPLE_LOG).split("\r\n").map((line, at) => (at === 0 ? line.replace(/,place$/, "") : line.replace(/,$/, ""))).join("\r\n");
    expect(expectOk(parseCsvExport(older))).toEqual(SAMPLE_LOG);
  });

  it("quotes fields holding a comma, a quote or a line break", () => {
    const csv = logToCsv(AWKWARD);
    expect(csv).toContain('"Domaine ""Les Trois Pies""","Rouge, Vieilles Vignes"');
    expect(csv).toContain('"First line.\nSecond line, with a comma.\r\nAnd a third."');
    expect(csv).toContain('"  kept its spaces  "');
  });

  it("reads columns in any order, with headings in any case", () => {
    const rows = parseCsvRows(logToCsv(SAMPLE_LOG))!;
    const reversed = rows.map((row, index) => [...row].reverse().map((field) => (index === 0 ? field.toUpperCase() : field)));
    const csv = reversed.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\n");
    expect(expectOk(parseCsvExport(csv))).toEqual(SAMPLE_LOG);
  });

  it("still reads a file made when the column was called colour, as CSV and as JSON", () => {
    const csv = logToCsv(SAMPLE_LOG);
    expect(csv.split("\r\n")[0]).toContain(",grapes,color,style,");
    expect(expectOk(parseCsvExport(csv.replace(",grapes,color,style,", ",grapes,colour,style,")))).toEqual(SAMPLE_LOG);
    const json = logToJson(SAMPLE_LOG);
    expect(json).toContain('"color": "red"');
    expect(json).not.toContain('"colour"');
    expect(expectOk(parseJsonExport(json.replaceAll('"color":', '"colour":')))).toEqual(SAMPLE_LOG);
  });

  it("treats an empty text as missing", () => {
    const csv = logToCsv([entry({ bottleId: 31, wineId: 31, region: "", note: "" })]);
    expect(expectOk(parseCsvExport(csv))[0]).toMatchObject({ region: null, note: null });
  });

  it("refuses a file that is not a Cloud Wine log, without throwing", () => {
    expect(parseCsvExport("")).toEqual({ ok: false, error: "This file is empty." });
    expect(parseCsvExport("producer,name\nA,B\n")).toMatchObject({ ok: false, error: expect.stringContaining("no bottle_id") });
    expect(parseCsvExport(`${EXPORT_COLUMNS.join(",")}\n"never closed`)).toEqual({ ok: false, error: "A quoted field in this file is never closed." });
  });

  it("says which line is wrong", () => {
    const lines = logToCsv(SAMPLE_LOG).split("\r\n");
    lines[2] = lines[2].replace(",in_cellar,", ",somewhere,");
    expect(parseCsvExport(lines.join("\r\n"))).toEqual({ ok: false, error: "Line 3 has a status that is not in_cellar or consumed." });
    const bad = logToCsv(SAMPLE_LOG).replace("\r\n1,1,", "\r\none,1,");
    expect(parseCsvExport(bad)).toEqual({ ok: false, error: "Line 2 has no bottle_id." });
  });
});

describe("parseCsvRows", () => {
  it("splits fields and rows, keeping empty fields and skipping empty lines", () => {
    expect(parseCsvRows('a,b,c\r\n1,,3\n\n"x ""y""",,""\n')).toEqual([
      ["a", "b", "c"],
      ["1", "", "3"],
      ['x "y"', "", ""],
    ]);
    expect(parseCsvRows("")).toEqual([]);
    expect(parseCsvRows('"open')).toBeNull();
  });
});

describe("exportFilename", () => {
  it("is dated by the day where the app runs", () => {
    expect(exportFilename("csv", new Date(2026, 11, 2, 9))).toBe("cloud-wine-log-2026-12-02.csv");
    expect(exportFilename("json", new Date(2027, 0, 5, 23))).toBe("cloud-wine-log-2027-01-05.json");
  });
});

describe("the log from the database", () => {
  let temp: TempDatabase;
  beforeEach(() => {
    temp = openTempDatabase();
  });
  afterEach(() => temp.cleanup());

  /** Original sample data. */
  function fill() {
    const { db } = temp;
    const syrah = createWine(db, { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021, appellation: "Walla Walla Valley", region: "Washington", country: "United States", grapes: ["Syrah", "Viognier"], colour: "red", style: "still" });
    const fizz = createWine(db, { producer: "Cave Lumière", name: "Brut, Réserve", colour: "white" });
    const first = addBottle(db, { wineId: syrah.id, addedAt: "2026-11-01T12:00:00.000Z" });
    const second = addBottle(db, { wineId: syrah.id, addedAt: "2026-11-01T12:00:00.000Z" });
    const third = addBottle(db, { wineId: fizz.id, addedAt: "2026-11-05T12:00:00.000Z" });
    updateBottle(db, first.id, { status: "consumed", consumedAt: "2026-11-20T20:00:00.000Z", rating: 4, note: 'Lovely with "the" stew,\nsaid everyone.' });
    createWine(db, { producer: "Never Stocked", name: "Blanc" });
    return { syrah, fizz, first, second, third };
  }

  it("holds every bottle ever logged, in the cellar and drunk, with its wine", () => {
    const { syrah, fizz, first, second, third } = fill();
    const log = logEntries(temp.db);
    expect(log.map((e) => [e.bottleId, e.wineId, e.inCellar])).toEqual([
      [first.id, syrah.id, false],
      [second.id, syrah.id, true],
      [third.id, fizz.id, true],
    ]);
    expect(log[0]).toEqual({
      bottleId: first.id,
      wineId: syrah.id,
      producer: "Hollow Oak Cellars",
      name: "Estate Syrah",
      vintage: 2021,
      appellation: "Walla Walla Valley",
      region: "Washington",
      country: "United States",
      grapes: ["Syrah", "Viognier"],
      colour: "red",
      style: "still",
      inCellar: false,
      addedAt: "2026-11-01T12:00:00.000Z",
      consumedAt: "2026-11-20T20:00:00.000Z",
      rating: 4,
      note: 'Lovely with "the" stew,\nsaid everyone.',
    });
    expect(log[2]).toMatchObject({ vintage: null, appellation: null, grapes: [], consumedAt: null, rating: null, note: null });
  });

  it("is empty for an empty cellar", () => {
    expect(logEntries(temp.db)).toEqual([]);
  });

  it("round-trips through both files", () => {
    fill();
    const log = logEntries(temp.db);
    expect(expectOk(parseCsvExport(logToCsv(log)))).toEqual(log);
    expect(expectOk(parseJsonExport(logToJson(log)))).toEqual(log);
  });

  it("puts the days into words for the screen", () => {
    fill();
    const [drunk, kept] = logBottles(temp.db);
    expect(drunk).toMatchObject({ addedDay: "November 1, 2026", drunkDay: "November 20, 2026" });
    expect(kept).toMatchObject({ addedDay: "November 1, 2026", drunkDay: "" });
  });
});
