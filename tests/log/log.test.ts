// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOG_SORT,
  LOG_SORTS,
  NO_LOG_FILTERS,
  filterLog,
  hasLogFilters,
  logLines,
  logTotals,
  logViewQuery,
  parseLogView,
  sortLog,
} from "@/lib/log/log";
import { SAMPLE_LOG, bottle, entry } from "./sample";

const ids = (entries: { bottleId: number }[]) => entries.map((e) => e.bottleId);

describe("sortLog", () => {
  it("shows the newest logged first unless asked otherwise", () => {
    expect(DEFAULT_LOG_SORT).toBe("newest");
    // 2 and 3 were logged at the same moment: the later one first.
    expect(ids(sortLog(SAMPLE_LOG))).toEqual([6, 5, 4, 3, 2, 1, 7]);
    expect(ids(sortLog(SAMPLE_LOG, "oldest"))).toEqual([7, 1, 2, 3, 4, 5, 6]);
  });

  it("puts the last drunk first, and bottles still in the cellar after them", () => {
    expect(ids(sortLog(SAMPLE_LOG, "drunk"))).toEqual([5, 1, 3, 7, 6, 4, 2]);
  });

  it("sorts by producer A to Z, ignoring case and accents", () => {
    expect(sortLog(SAMPLE_LOG, "producer").map((e) => e.producer)).toEqual([
      "Bodega Sin Lugar",
      "Cave Lumière",
      "Clos des Alouettes",
      "Clos des Alouettes",
      "Mas de la Garrigue",
      "Quinta da Serra Alta",
      "Tarn Hollow",
    ]);
    const mixed = [entry({ producer: "élan" }), entry({ producer: "Zed" }), entry({ producer: "Alto" })];
    expect(sortLog(mixed, "producer").map((e) => e.producer)).toEqual(["Alto", "élan", "Zed"]);
  });

  it("sorts by vintage either way, with non-vintage last both times", () => {
    expect(sortLog(SAMPLE_LOG, "vintage-old").map((e) => e.vintage)).toEqual([2014, 2018, 2019, 2021, 2022, 2022, null]);
    expect(sortLog(SAMPLE_LOG, "vintage-young").map((e) => e.vintage)).toEqual([2022, 2022, 2021, 2019, 2018, 2014, null]);
  });

  it("puts the best rated first and bottles with no rating last", () => {
    expect(sortLog(SAMPLE_LOG, "rating").map((e) => e.rating)).toEqual([5, 4, 2, null, null, null, null]);
    // Among the unrated, the drunk one comes before the ones in the cellar.
    expect(ids(sortLog(SAMPLE_LOG, "rating"))[3]).toBe(5);
  });

  it("sorts by place: country, then region, with wines of no country last", () => {
    expect(sortLog(SAMPLE_LOG, "place").map((e) => [e.country, e.region])).toEqual([
      ["Australia", "Barossa"],
      ["France", "Loire"],
      ["France", "Loire"],
      ["France", "Rhône"],
      ["France", null],
      ["Portugal", "Douro"],
      [null, null],
    ]);
  });

  it("leaves the list it was given alone, and gives the same order whatever order it came in", () => {
    const before = ids(SAMPLE_LOG);
    for (const sort of LOG_SORTS) {
      const sorted = ids(sortLog(SAMPLE_LOG, sort));
      expect(ids(sortLog([...SAMPLE_LOG].reverse(), sort))).toEqual(sorted);
      expect(sorted).toHaveLength(SAMPLE_LOG.length);
    }
    expect(ids(SAMPLE_LOG)).toEqual(before);
  });
});

describe("filterLog", () => {
  const only = (filters: Partial<typeof NO_LOG_FILTERS>) => ids(filterLog(SAMPLE_LOG, { ...NO_LOG_FILTERS, ...filters }));

  it("shows everything with no filters", () => {
    expect(only({})).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(hasLogFilters(NO_LOG_FILTERS)).toBe(false);
    expect(hasLogFilters({ ...NO_LOG_FILTERS, search: "  " })).toBe(false);
    expect(hasLogFilters({ ...NO_LOG_FILTERS, show: "drunk" })).toBe(true);
  });

  it("narrows to bottles in the cellar or bottles drunk", () => {
    expect(only({ show: "cellar" })).toEqual([2, 4, 6]);
    expect(only({ show: "drunk" })).toEqual([1, 3, 5, 7]);
  });

  it("narrows by colour and by place at any rung", () => {
    expect(only({ colour: "white" })).toEqual([2, 3, 5]);
    expect(only({ place: ["france"] })).toEqual([2, 3, 4, 5]);
    expect(only({ place: ["France", "Rhone Valley"] })).toEqual([4]);
    expect(only({ place: ["France", "Rhône Valley", "Northern Rhône", "Côte-Rôtie"] })).toEqual([4]);
    // A place counts only under its own country.
    expect(only({ place: ["Portugal", "Loire Valley"] })).toEqual([]);
  });

  it("searches names, places, grapes, style and notes, ignoring accents and word order", () => {
    expect(only({ search: "cote rot" })).toEqual([4]);
    expect(only({ search: "viognier garrigue" })).toEqual([4]);
    expect(only({ search: "LAMB" })).toEqual([1]);
    expect(only({ search: "sparkling" })).toEqual([5]);
    expect(only({ search: "nv" })).toEqual([5]);
    expect(only({ search: "2022" })).toEqual([2, 3]);
    expect(only({ search: "zinfandel" })).toEqual([]);
  });

  it("combines filters", () => {
    expect(only({ search: "sancerre", show: "drunk" })).toEqual([3]);
  });
});

describe("logLines", () => {
  it("puts bottles of one wine added to the cellar on the same day on one line", () => {
    const lines = logLines([
      bottle({ bottleId: 1, wineId: 9 }),
      bottle({ bottleId: 2, wineId: 9 }),
      bottle({ bottleId: 3, wineId: 9 }),
      bottle({ bottleId: 4, wineId: 9, addedDay: "November 2, 2026" }),
      bottle({ bottleId: 5, wineId: 8 }),
    ]);
    expect(lines.map((line) => [line.bottleId, line.bottles])).toEqual([
      [1, 3],
      [4, 1],
      [5, 1],
    ]);
  });

  it("gives every bottle that has been drunk its own line", () => {
    const drunk = { inCellar: false, consumedAt: "2026-11-20T20:00:00.000Z", drunkDay: "November 20, 2026" };
    const lines = logLines([
      bottle({ bottleId: 1, wineId: 9, ...drunk }),
      bottle({ bottleId: 2, wineId: 9, ...drunk }),
      bottle({ bottleId: 3, wineId: 9 }),
    ]);
    expect(lines.map((line) => line.bottles)).toEqual([1, 1, 1]);
  });

  it("only joins bottles that sit next to each other, and counts every bottle once", () => {
    const list = [bottle({ bottleId: 1, wineId: 9 }), bottle({ bottleId: 2, wineId: 8 }), bottle({ bottleId: 3, wineId: 9 })];
    const lines = logLines(list);
    expect(lines).toHaveLength(3);
    expect(lines.reduce((sum, line) => sum + line.bottles, 0)).toBe(list.length);
    // The list given is left alone.
    expect(list[0]).not.toHaveProperty("bottles");
  });
});

describe("logTotals", () => {
  it("counts bottles, wines, and how many are in the cellar or drunk", () => {
    expect(logTotals(SAMPLE_LOG)).toEqual({ bottles: 7, wines: 6, inCellar: 3, drunk: 4 });
    expect(logTotals([])).toEqual({ bottles: 0, wines: 0, inCellar: 0, drunk: 0 });
  });
});

describe("the log's page address", () => {
  it("reads the filters and the order, dropping anything odd", () => {
    expect(parseLogView({})).toEqual({ filters: NO_LOG_FILTERS, sort: "newest" });
    expect(parseLogView({ q: "syrah", show: "drunk", colour: "red", place: " France › Rhône Valley ", sort: "rating" })).toEqual({
      filters: { search: "syrah", show: "drunk", colour: "red", place: ["France", "Rhône Valley"] },
      sort: "rating",
    });
    // An older address with a country and a region.
    expect(parseLogView({ country: "France", region: "Rhône" }).filters.place).toEqual(["France", "Rhône Valley"]);
    expect(parseLogView({ show: "gone", colour: "blue", sort: "price", q: ["a", "b"] })).toEqual({
      filters: { ...NO_LOG_FILTERS, search: "a" },
      sort: "newest",
    });
  });

  it("writes them back, and nothing at all for the log as it first opens", () => {
    expect(logViewQuery({ filters: NO_LOG_FILTERS, sort: "newest" })).toBe("");
    const view = {
      filters: { search: "syrah", show: "drunk" as const, colour: "red" as const, place: ["France", "Rhône Valley"] },
      sort: "rating" as const,
    };
    const query = logViewQuery(view);
    expect(query.startsWith("?")).toBe(true);
    expect(parseLogView(Object.fromEntries(new URLSearchParams(query)))).toEqual(view);
  });
});
