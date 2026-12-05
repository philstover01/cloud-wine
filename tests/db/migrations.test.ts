// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  DATABASE_FILENAME,
  addBottle,
  addResearch,
  createWine,
  getDataDir,
  getDatabasePath,
  listWines,
  openDatabase,
} from "@/lib/db";
import { type TempDatabase, openTempDatabase } from "./helpers";

let temp: TempDatabase | undefined;
afterEach(() => {
  temp?.cleanup();
  temp = undefined;
});

function tableNames(t: TempDatabase): string[] {
  return t.db
    .all<{ name: string }>(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name",
    )
    .map((row) => row.name);
}

function columnNames(t: TempDatabase, table: string): string[] {
  return t.db.all<{ name: string }>(`select name from pragma_table_info('${table}')`).map((row) => row.name);
}

describe("DATA_DIR config", () => {
  it("defaults to ./data and honours DATA_DIR", () => {
    expect(getDataDir({})).toBe(path.resolve("data"));
    expect(getDataDir({ DATA_DIR: "  " })).toBe(path.resolve("data"));
    expect(getDataDir({ DATA_DIR: "/srv/cellar" })).toBe("/srv/cellar");
    expect(getDatabasePath("/srv/cellar")).toBe(path.join("/srv/cellar", DATABASE_FILENAME));
  });
});

describe("migrations", () => {
  it("creates the schema in a temp DATA_DIR", () => {
    temp = openTempDatabase();

    expect(temp.path).toBe(path.join(temp.dataDir, DATABASE_FILENAME));
    expect(fs.existsSync(temp.path)).toBe(true);
    expect(tableNames(temp)).toEqual([
      "bottle_places",
      "bottles",
      "cabinet_rows",
      "cabinet_sections",
      "cabinets",
      "devices",
      "event_bottles",
      "events",
      "members",
      "pairing_codes",
      "photos",
      "research",
      "research_jobs",
      "research_queue_state",
      "wines",
    ]);

    expect(columnNames(temp, "wines")).toEqual(
      expect.arrayContaining([
        "producer", "name", "vintage", "appellation", "region", "country",
        "grapes", "colour", "style", "lat", "lng",
      ]),
    );
    expect(columnNames(temp, "bottles")).toEqual(
      expect.arrayContaining(["wine_id", "status", "added_at", "consumed_at", "rating", "note"]),
    );
    expect(columnNames(temp, "research")).toEqual(
      expect.arrayContaining([
        "wine_id", "ready_from", "peak", "drink_by", "rung", "confidence",
        "reason", "sources", "overridden", "created_at", "created_by",
      ]),
    );
    expect(columnNames(temp, "photos")).toEqual(expect.arrayContaining(["bottle_id", "path"]));
    expect(columnNames(temp, "event_bottles")).toEqual(["event_id", "bottle_id"]);
  });

  it("adds the deeper rungs of a wine's place and where its grapes come from (0005)", () => {
    temp = openTempDatabase();
    expect(columnNames(temp, "wines")).toEqual(expect.arrayContaining(["sub_region", "vineyard"]));
    expect(columnNames(temp, "research")).toEqual(expect.arrayContaining(["grape_sources"]));

    // Rows written without them read back as empty, as rows from before the migration do.
    const wine = createWine(temp.db, { producer: "Hollow Oak", name: "Estate Red", vintage: 2021 });
    expect(wine).toMatchObject({ subRegion: null, vineyard: null });
    const research = addResearch(temp.db, { wineId: wine.id, rung: 4, confidence: "low", reason: "Only the label." });
    expect(research.grapeSources).toEqual([]);

    const deeper = createWine(temp.db, {
      producer: "Hollow Oak",
      name: "Hillside",
      vintage: 2021,
      appellation: "Sta. Rita Hills",
      subRegion: "Santa Ynez Valley",
      vineyard: "Upper Bench",
    });
    expect(listWines(temp.db).find((w) => w.id === deeper.id)).toMatchObject({ subRegion: "Santa Ynez Valley", vineyard: "Upper Bench" });
    const sources = [{ area: "Sonoma County", source: { title: "Winery page", url: "https://example.com/a" } }, { area: "Lodi", source: null }];
    expect(addResearch(temp.db, { wineId: wine.id, rung: 3, confidence: "low", reason: "A blend.", grapeSources: sources }).grapeSources).toEqual(sources);
  });

  it("adds what was paid per bottle and the research's price estimate (0007), without rebuilding a table", () => {
    temp = openTempDatabase();
    expect(columnNames(temp, "bottles")).toEqual(expect.arrayContaining(["paid_cents"]));
    expect(columnNames(temp, "research")).toEqual(expect.arrayContaining(["price"]));

    // Only added columns: rebuilding the bottles table would take its photos and places with it.
    const sql = fs.readFileSync(path.join(process.cwd(), "drizzle", "0007_cellar_value.sql"), "utf8");
    expect(sql).not.toMatch(/drop table|create table/i);

    const wine = createWine(temp.db, { producer: "Hollow Oak", name: "Estate Red", vintage: 2021 });
    expect(addBottle(temp.db, { wineId: wine.id }).paidCents).toBeNull();
    expect(addBottle(temp.db, { wineId: wine.id, paidCents: 2450 }).paidCents).toBe(2450);
    expect(addResearch(temp.db, { wineId: wine.id, rung: 4, confidence: "low", reason: "Only the label." }).price).toBeNull();
    const price = { low: 40, high: 55, confidence: "medium" as const, sources: [{ title: "Shop", url: "https://example.com/shop" }], asOf: null };
    expect(addResearch(temp.db, { wineId: wine.id, rung: 2, confidence: "medium", reason: "Listings.", price }).price).toEqual(price);
  });

  it("creates a missing DATA_DIR, and reopening keeps the data", () => {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-test-"));
    const dataDir = path.join(parent, "nested", "data");
    try {
      const first = openDatabase({ dataDir });
      createWine(first.db, { producer: "Hollow Oak", name: "Estate Red", vintage: 2021 });
      first.close();

      const second = openDatabase({ dataDir });
      expect(listWines(second.db).map((w) => w.producer)).toEqual(["Hollow Oak"]);
      second.close();
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  });
});
