// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { STUB_FIXTURES } from "@/lib/ai/stub";
import type { DrinkStatus } from "@/lib/ai/types";
import { cellarInventory } from "@/lib/cellar/inventory";
import { addBottle, createWine, getResearchOverride, listBottles, listResearch, listWines } from "@/lib/db";
import { demoCellar } from "@/lib/demo/cellar";
import { isDemoMode, seedDemoCellar } from "@/lib/demo/seed";
import { getOwnDates, windowInForce } from "@/lib/research/override";
import { drinkStatus } from "@/lib/research/status";
import { wineIdentityKey } from "@/lib/wines/identity";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

// Local-time days, so nothing here depends on the time zone.
const TODAY = new Date(2026, 11, 2, 9, 15);
const LATER_TODAY = new Date(2026, 11, 2, 22, 40);

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

/** Every row the seed writes, as plain data. */
function everything(db: TempDatabase["db"]) {
  const wines = listWines(db);
  return {
    wines,
    bottles: listBottles(db),
    research: wines.map((wine) => listResearch(db, wine.id)),
    own: wines.map((wine) => getResearchOverride(db, wine.id) ?? null),
  };
}

describe("the sample cellar", () => {
  it("has about 30 bottles in the cellar and a few already drunk", () => {
    const cellar = demoCellar(TODAY);
    const inCellar = cellar.reduce((sum, wine) => sum + wine.bottlesInCellar, 0);
    const drunk = cellar.reduce((sum, wine) => sum + wine.drunk.length, 0);
    expect(inCellar).toBe(30);
    expect(drunk).toBe(6);
    expect(cellar).toHaveLength(19);
  });

  it("is the same whatever the time of day", () => {
    expect(demoCellar(LATER_TODAY)).toEqual(demoCellar(TODAY));
  });

  it("moves with the year, so the statuses are the same whenever it is started", () => {
    const statuses = (today: Date) =>
      demoCellar(today).map(({ research }) => drinkStatus(research, today));
    expect(statuses(new Date(2031, 5, 14))).toEqual(statuses(TODAY));

    const now = demoCellar(TODAY);
    const later = demoCellar(new Date(2031, 5, 14));
    expect(later.map((w) => w.wine.vintage)).toEqual(now.map((w) => (w.wine.vintage === null ? null : w.wine.vintage + 5)));
  });

  it("shows every status among the bottles in the cellar", () => {
    const counts: Partial<Record<DrinkStatus, number>> = {};
    for (const { research, bottlesInCellar } of demoCellar(TODAY)) {
      if (bottlesInCellar === 0) continue;
      const status = drinkStatus(research, TODAY)!;
      counts[status] = (counts[status] ?? 0) + 1;
    }
    expect(counts).toEqual({ hold: 3, ready: 4, peak: 5, drink_up: 4, past: 1 });
  });

  it("has sensible windows, ratings and dates", () => {
    for (const sample of demoCellar(TODAY)) {
      const { readyFrom, peak, drinkBy } = sample.research;
      expect(readyFrom).toBeLessThanOrEqual(peak);
      expect(peak).toBeLessThanOrEqual(drinkBy);
      if (sample.wine.vintage !== null) expect(readyFrom).toBeGreaterThanOrEqual(sample.wine.vintage);
      expect(sample.addedAt.getTime()).toBeLessThan(TODAY.getTime());
      expect(sample.bottlesInCellar + sample.drunk.length).toBeGreaterThan(0);
      for (const bottle of sample.drunk) {
        expect(bottle.consumedAt.getTime()).toBeGreaterThan(sample.addedAt.getTime());
        expect(bottle.consumedAt.getTime()).toBeLessThan(TODAY.getTime());
        if (bottle.rating !== null) expect([1, 2, 3, 4, 5]).toContain(bottle.rating);
      }
      // Rung 4 is "only the label to go on": low confidence and nothing to cite.
      expect(sample.research.rung === 4).toBe(sample.research.confidence === "low");
      expect(sample.research.sources.length === 0).toBe(sample.research.rung === 4);
    }
  });

  it("is original: no wine twice, none of the stub's wines, links only to example.com", () => {
    const cellar = demoCellar(TODAY);
    const keys = cellar.map(({ wine }) => wineIdentityKey(wine));
    expect(new Set(keys).size).toBe(keys.length);

    const stubProducers = new Set(STUB_FIXTURES.map((f) => f.label.producer));
    for (const { wine, research } of cellar) {
      expect(stubProducers.has(wine.producer)).toBe(false);
      for (const source of research.sources) {
        expect(source.url.startsWith("https://example.com/cloud-wine-demo/")).toBe(true);
        expect(source.url).toMatch(/^[\x21-\x7e]+$/);
      }
    }
  });
});

describe("seedDemoCellar", () => {
  it("fills an empty database with the sample cellar", () => {
    expect(seedDemoCellar(temp.db, TODAY)).toEqual({ seeded: true, wines: 19, bottlesInCellar: 30, bottlesDrunk: 6 });

    expect(listWines(temp.db)).toHaveLength(19);
    expect(listBottles(temp.db, { status: "in_cellar" })).toHaveLength(30);
    const drunk = listBottles(temp.db, { status: "consumed" });
    expect(drunk).toHaveLength(6);
    expect(drunk.every((bottle) => bottle.consumedAt !== null && bottle.consumedAt > bottle.addedAt)).toBe(true);
  });

  it("gives the same rows for the same day, in a fresh database each time", () => {
    seedDemoCellar(temp.db, TODAY);
    const first = everything(temp.db);

    const other = openTempDatabase();
    try {
      seedDemoCellar(other.db, LATER_TODAY);
      expect(everything(other.db)).toEqual(first);
    } finally {
      other.cleanup();
    }
  });

  it("gives every wine research, with nothing left for the queue or a provider", () => {
    seedDemoCellar(temp.db, TODAY);
    for (const wine of listWines(temp.db)) {
      const rows = listResearch(temp.db, wine.id);
      expect(rows).toHaveLength(1);
      expect(rows[0].createdAt > wine.createdAt).toBe(true);
    }
  });

  it("keeps the one drink-by year set by hand apart from the research", () => {
    seedDemoCellar(temp.db, TODAY);
    const wine = listWines(temp.db).find((w) => w.producer === "Fattoria Colle Ventoso")!;
    const current = windowInForce(listResearch(temp.db, wine.id)[0], getOwnDates(temp.db, wine.id));
    expect(current.window).toEqual({ readyFrom: 2023, peak: 2028, drinkBy: 2031 });
    expect(current.own).toEqual({ readyFrom: false, peak: false, drinkBy: true });
    expect(listResearch(temp.db, wine.id)[0].drinkBy).toBe(2033);

    const others = listWines(temp.db).filter((w) => w.id !== wine.id);
    expect(others.every((w) => getResearchOverride(temp.db, w.id) === undefined)).toBe(true);
  });

  it("shows on the cellar home as 17 wines, most urgent first", () => {
    seedDemoCellar(temp.db, TODAY);
    const list = cellarInventory(temp.db, TODAY);
    expect(list).toHaveLength(17);
    expect(list.reduce((sum, wine) => sum + wine.bottles, 0)).toBe(30);
    expect(list.every((wine) => wine.status !== null)).toBe(true);
    expect(list[0].status).toBe("past");
    expect(list.at(-1)?.status).toBe("hold");
  });

  it("never writes into a cellar that already has something in it", () => {
    const mine = createWine(temp.db, { producer: "Our Own", name: "House Red", vintage: 2020 });
    addBottle(temp.db, { wineId: mine.id });
    const before = everything(temp.db);

    expect(seedDemoCellar(temp.db, TODAY)).toEqual({ seeded: false });
    expect(everything(temp.db)).toEqual(before);
  });

  it("does nothing the second time", () => {
    seedDemoCellar(temp.db, TODAY);
    const before = everything(temp.db);
    expect(seedDemoCellar(temp.db, TODAY)).toEqual({ seeded: false });
    expect(everything(temp.db)).toEqual(before);
  });
});

describe("isDemoMode", () => {
  it("is on only when CLOUD_WINE_DEMO is 1", () => {
    expect(isDemoMode({ CLOUD_WINE_DEMO: "1" })).toBe(true);
    expect(isDemoMode({ CLOUD_WINE_DEMO: " 1 " })).toBe(true);
    expect(isDemoMode({})).toBe(false);
    expect(isDemoMode({ CLOUD_WINE_DEMO: "0" })).toBe(false);
    expect(isDemoMode({ CLOUD_WINE_DEMO: "true" })).toBe(false);
  });
});
