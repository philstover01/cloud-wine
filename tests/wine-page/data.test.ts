// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addBottle, addPhoto, addResearch, createWine } from "@/lib/db";
import { setOwnDates } from "@/lib/research/override";
import { winePage } from "@/lib/wines/page";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const TODAY = new Date(2026, 11, 2);

// Original sample data; not a real wine or a real source.
const wineInput = {
  producer: "Quinta do Melro",
  name: "Reserva",
  vintage: 2019,
  appellation: "Douro",
  region: "Douro",
  country: "Portugal",
  grapes: ["Touriga Nacional"],
  colour: "red" as const,
  style: "still",
};

describe("winePage", () => {
  it("is undefined for a wine that is not on the list", () => {
    expect(winePage(temp.db, 99, TODAY)).toBeUndefined();
  });

  it("gives a wine with no research, no photo and no bottles", () => {
    const wine = createWine(temp.db, wineInput);
    const page = winePage(temp.db, wine.id, TODAY)!;
    expect(page).toMatchObject({ id: wine.id, producer: "Quinta do Melro", vintage: 2019, grapes: ["Touriga Nacional"], photo: null, bottles: [] });
    expect(page.report).toMatchObject({ status: null, research: null, history: [], researching: false });
  });

  it("gives the window in force, the research behind it and its sources", () => {
    const { db } = temp;
    const wine = createWine(db, wineInput);
    addResearch(db, {
      wineId: wine.id,
      readyFrom: 2024,
      peak: 2028,
      drinkBy: 2034,
      rung: 3,
      confidence: "medium",
      reason: "Sample reason.",
      sources: [{ title: "Sample source", url: "https://example.com/cloud-wine-test/douro-2019" }],
    });
    setOwnDates(db, wine.id, { drinkBy: 2040 });

    const { report } = winePage(db, wine.id, TODAY)!;
    expect(report.status).toBe("ready");
    expect(report.window).toEqual({ readyFrom: 2024, peak: 2028, drinkBy: 2040 });
    expect(report.own).toEqual({ readyFrom: false, peak: false, drinkBy: true });
    expect(report.research).toMatchObject({ rung: 3, confidence: "medium", drinkBy: 2034 });
    expect(report.research?.sources).toEqual([{ title: "Sample source", url: "https://example.com/cloud-wine-test/douro-2019" }]);
  });

  it("lists bottles in the cellar first, then the ones drunk, latest first", () => {
    const { db } = temp;
    const wine = createWine(db, wineInput);
    const other = createWine(db, { ...wineInput, vintage: 2020 });
    addBottle(db, { wineId: wine.id, addedAt: "2026-11-01T12:00:00.000Z", status: "consumed", consumedAt: "2026-11-10T12:00:00.000Z", rating: 4, note: "  Lovely with the stew. " });
    addBottle(db, { wineId: wine.id, addedAt: "2026-11-01T12:00:00.000Z", status: "consumed", consumedAt: "2026-11-20T12:00:00.000Z" });
    addBottle(db, { wineId: wine.id, addedAt: "2026-11-02T12:00:00.000Z" });
    addBottle(db, { wineId: wine.id, addedAt: "2026-11-01T12:00:00.000Z", note: "   " });
    addBottle(db, { wineId: other.id });

    const { bottles } = winePage(db, wine.id, TODAY)!;
    expect(bottles.map((b) => [b.inCellar, b.addedAt.slice(0, 10), b.consumedAt?.slice(0, 10) ?? null])).toEqual([
      [true, "2026-11-01", null],
      [true, "2026-11-02", null],
      [false, "2026-11-01", "2026-11-20"],
      [false, "2026-11-01", "2026-11-10"],
    ]);
    expect(bottles[3]).toMatchObject({ rating: 4, note: "Lovely with the stew." });
    expect(bottles[0].note).toBeNull();
  });

  it("shows the newest label photo of any bottle of the wine", () => {
    const { db } = temp;
    const wine = createWine(db, wineInput);
    const first = addBottle(db, { wineId: wine.id });
    const second = addBottle(db, { wineId: wine.id });
    addPhoto(db, { bottleId: second.id, path: "photos/2026/aaaa.jpg" });
    addPhoto(db, { bottleId: first.id, path: "photos/2026/bbbb.jpg" });
    expect(winePage(db, wine.id, TODAY)!.photo).toBe("/api/photos/2026/bbbb.jpg");
  });
});
