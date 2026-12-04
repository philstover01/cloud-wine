// @vitest-environment node
import { flattenPlaces } from "@/lib/origins/ladder";
import { describe, expect, it } from "vitest";
import {
  groupByStatus,
  type CellarWine,
  NO_FILTERS,
  cellarFiltersQuery,
  cellarPlaces,
  cellarTotals,
  countOf,
  drinkSoon,
  filterCellar,
  hasFilters,
  parseCellarFilters,
  sortByUrgency,
  windowLine,
} from "@/lib/cellar/list";

let nextId = 1;
/** A wine for the list; original sample data. */
function wine(changes: Partial<CellarWine> = {}): CellarWine {
  return {
    id: nextId++,
    producer: "Halden Brook",
    name: "Estate Red",
    vintage: 2020,
    appellation: null,
    region: null,
    country: null,
    grapes: [],
    colour: "red",
    bottles: 1,
    status: "ready",
    window: { readyFrom: 2024, peak: 2028, drinkBy: 2034 },
    own: { readyFrom: false, peak: false, drinkBy: false },
    confidence: "medium",
    photo: null,
    research: "done",
    ...changes,
  };
}

const names = (wines: CellarWine[]) => wines.map((w) => w.producer);

describe("sortByUrgency", () => {
  it("puts Past and Drink up first, then Peak, Ready and Hold, and wines with no window last", () => {
    const cellar = [
      wine({ producer: "Hold", status: "hold" }),
      wine({ producer: "None", status: null, window: { readyFrom: null, peak: null, drinkBy: null } }),
      wine({ producer: "Ready", status: "ready" }),
      wine({ producer: "Drink up", status: "drink_up" }),
      wine({ producer: "Peak", status: "peak" }),
      wine({ producer: "Past", status: "past" }),
    ];
    expect(names(sortByUrgency(cellar))).toEqual(["Past", "Drink up", "Peak", "Ready", "Hold", "None"]);
  });

  it("gives the same order whatever order the wines arrive in", () => {
    const cellar = (["hold", "past", "ready", null, "peak", "drink_up"] as const).map((status) =>
      wine({ producer: String(status), status }),
    );
    const expected = ["past", "drink_up", "peak", "ready", "hold", "null"];
    expect(names(sortByUrgency(cellar))).toEqual(expected);
    expect(names(sortByUrgency([...cellar].reverse()))).toEqual(expected);
  });

  it("within a status puts the earlier drink-by year first, and a missing year last", () => {
    const cellar = [
      wine({ producer: "No year", status: "ready", window: { readyFrom: 2020, peak: null, drinkBy: null } }),
      wine({ producer: "By 2036", status: "ready", window: { readyFrom: 2020, peak: null, drinkBy: 2036 } }),
      wine({ producer: "By 2031", status: "ready", window: { readyFrom: 2020, peak: null, drinkBy: 2031 } }),
    ];
    expect(names(sortByUrgency(cellar))).toEqual(["By 2031", "By 2036", "No year"]);
  });

  it("orders Hold by the year the wine is ready, not the year it ends", () => {
    const cellar = [
      wine({ producer: "Ready 2032", status: "hold", window: { readyFrom: 2032, peak: null, drinkBy: 2040 } }),
      wine({ producer: "Ready 2029", status: "hold", window: { readyFrom: 2029, peak: null, drinkBy: 2050 } }),
    ];
    expect(names(sortByUrgency(cellar))).toEqual(["Ready 2029", "Ready 2032"]);
  });

  it("falls back to producer, name, then vintage with non-vintage last, ignoring case and accents", () => {
    const level = { status: "peak", window: { readyFrom: 2020, peak: 2026, drinkBy: 2030 } } as const;
    const cellar = [
      wine({ ...level, producer: "Zephyr Hill", name: "Syrah" }),
      wine({ ...level, producer: "Éclat du Sud", name: "Blanc", vintage: null }),
      wine({ ...level, producer: "eclat du sud", name: "Blanc", vintage: 2021 }),
      wine({ ...level, producer: "Éclat du Sud", name: "Blanc", vintage: 2019 }),
      wine({ ...level, producer: "Arbour Lane", name: "Rosé" }),
    ];
    expect(sortByUrgency(cellar).map((w) => `${w.producer} ${w.vintage ?? "NV"}`)).toEqual([
      "Arbour Lane 2020",
      "Éclat du Sud 2019",
      "eclat du sud 2021",
      "Éclat du Sud NV",
      "Zephyr Hill 2020",
    ]);
  });

  it("does not change the list it is given", () => {
    const cellar = [wine({ producer: "B", status: "hold" }), wine({ producer: "A", status: "past" })];
    sortByUrgency(cellar);
    expect(names(cellar)).toEqual(["B", "A"]);
  });
});

describe("drinkSoon", () => {
  it("is the wines whose window has closed or is closing, most urgent first", () => {
    const cellar = [
      wine({ producer: "Peak", status: "peak" }),
      wine({ producer: "Drink up 2027", status: "drink_up", window: { readyFrom: 2015, peak: 2020, drinkBy: 2027 } }),
      wine({ producer: "Past", status: "past", window: { readyFrom: 2010, peak: 2015, drinkBy: 2023 } }),
      wine({ producer: "Drink up 2026", status: "drink_up", window: { readyFrom: 2015, peak: 2020, drinkBy: 2026 } }),
      wine({ producer: "Hold", status: "hold" }),
      wine({ producer: "None", status: null }),
    ];
    expect(names(drinkSoon(cellar))).toEqual(["Past", "Drink up 2026", "Drink up 2027"]);
  });

  it("stops at the limit", () => {
    const cellar = Array.from({ length: 20 }, () => wine({ status: "drink_up" }));
    expect(drinkSoon(cellar)).toHaveLength(12);
    expect(drinkSoon(cellar, 3)).toHaveLength(3);
  });
});

describe("filterCellar", () => {
  const cellar = [
    wine({
      producer: "Domaine du Val Perché",
      name: "Côte-Rôtie Les Terrasses",
      vintage: 2018,
      appellation: "Côte-Rôtie",
      region: "Rhône",
      country: "France",
      grapes: ["Syrah"],
      colour: "red",
      status: "peak",
    }),
    wine({
      producer: "Domaine du Val Perché",
      name: "Condrieu",
      vintage: 2023,
      region: "Rhône",
      country: "France",
      grapes: ["Viognier"],
      colour: "white",
      status: "drink_up",
    }),
    wine({
      producer: "Cantina Monteluce",
      name: "Brut",
      vintage: null,
      region: "Lombardy",
      country: "Italy",
      grapes: ["Chardonnay", "Pinot Nero"],
      colour: "white",
      status: null,
    }),
    wine({ producer: "Saltmarsh", name: "Skin Contact", region: "Rhône", country: null, colour: "orange", status: "hold" }),
    wine({ producer: "Maison Clairval", name: "Rosé d'été", region: "Provence", country: "france", colour: "rose", status: "ready" }),
  ];
  const find = (filters: Partial<typeof NO_FILTERS>) => filterCellar(cellar, { ...NO_FILTERS, ...filters }).map((w) => w.name);

  it("returns everything, in the order given, with no filters", () => {
    expect(filterCellar(cellar, NO_FILTERS)).toEqual(cellar);
  });

  it("searches producer, name, vintage, place and grape, ignoring case, accents and punctuation", () => {
    expect(find({ search: "val perche" })).toEqual(["Côte-Rôtie Les Terrasses", "Condrieu"]);
    expect(find({ search: "COTE ROTIE" })).toEqual(["Côte-Rôtie Les Terrasses"]);
    expect(find({ search: "2023" })).toEqual(["Condrieu"]);
    expect(find({ search: "viognier" })).toEqual(["Condrieu"]);
    expect(find({ search: "lombardy" })).toEqual(["Brut"]);
    expect(find({ search: "d'ete" })).toEqual(["Rosé d'été"]);
  });

  it("needs every word, in any order, and matches part of a word", () => {
    expect(find({ search: "syrah val" })).toEqual(["Côte-Rôtie Les Terrasses"]);
    expect(find({ search: "cote rot" })).toEqual(["Côte-Rôtie Les Terrasses"]);
    expect(find({ search: "syrah italy" })).toEqual([]);
  });

  it("finds non-vintage wines and colours by their words", () => {
    expect(find({ search: "nv" })).toEqual(["Brut"]);
    expect(find({ search: "rosé" })).toEqual(["Rosé d'été"]);
    expect(find({ search: "orange" })).toEqual(["Skin Contact"]);
  });

  it("filters by colour", () => {
    expect(find({ colour: "white" })).toEqual(["Condrieu", "Brut"]);
  });

  it("filters by status, with 'none' for wines that have no window yet", () => {
    expect(find({ status: "peak" })).toEqual(["Côte-Rôtie Les Terrasses"]);
    expect(find({ status: "none" })).toEqual(["Brut"]);
  });

  it("filters by country, whatever the spelling's case", () => {
    expect(find({ place: ["France"] })).toEqual(["Côte-Rôtie Les Terrasses", "Condrieu", "Skin Contact", "Rosé d'été"]);
    expect(find({ place: ["FRANCE"] })).toEqual(find({ place: ["France"] }));
  });

  it("filters by a place at any rung, including rungs the wine does not name", () => {
    expect(find({ place: ["France", "Rhône Valley"] })).toEqual(["Côte-Rôtie Les Terrasses", "Condrieu", "Skin Contact"]);
    // Côte-Rôtie names only its appellation and "Rhône": the table puts it in the northern Rhône.
    expect(find({ place: ["France", "Rhône Valley", "Northern Rhône"] })).toEqual(["Côte-Rôtie Les Terrasses"]);
    expect(find({ place: ["France", "Rhône Valley", "Northern Rhône", "Côte-Rôtie"] })).toEqual(["Côte-Rôtie Les Terrasses"]);
    expect(find({ place: ["Italy", "Rhône Valley"] })).toEqual([]);
  });

  it("applies every filter together", () => {
    expect(find({ place: ["France"], colour: "white", search: "val" })).toEqual(["Condrieu"]);
    expect(find({ place: ["Italy"], status: "peak" })).toEqual([]);
  });

  it("lists every place at every rung, A to Z, with the bottles there or under it", () => {
    const places = flattenPlaces(cellarPlaces(cellar)).map(({ name, depth, count, own }) => ({ name, depth, count, own }));
    expect(places).toEqual([
      { name: "France", depth: 0, count: 4, own: 0 },
      { name: "Provence", depth: 1, count: 1, own: 1 },
      { name: "Rhône Valley", depth: 1, count: 3, own: 2 },
      { name: "Northern Rhône", depth: 2, count: 1, own: 0 },
      { name: "Côte-Rôtie", depth: 3, count: 1, own: 1 },
      { name: "Italy", depth: 0, count: 1, own: 0 },
      { name: "Lombardy", depth: 1, count: 1, own: 1 },
    ]);
    expect(cellarPlaces([wine()])).toEqual([]);
  });

  it("counts bottles, not wines, at each rung", () => {
    const [france] = cellarPlaces([
      wine({ appellation: "Sta. Rita Hills", country: "USA", bottles: 3 }),
      wine({ appellation: "Ballard Canyon", bottles: 2 }),
      wine({ region: "California", bottles: 1 }),
    ]);
    expect(flattenPlaces([france]).map(({ name, count }) => `${name} ${count}`)).toEqual([
      "United States 6",
      "California 6",
      "Central Coast 5",
      "Santa Barbara County 5",
      "Santa Ynez Valley 5",
      "Ballard Canyon 2",
      "Sta. Rita Hills 3",
    ]);
  });
});

describe("filters in the page address", () => {
  it("round-trips", () => {
    const filters = {
      search: "côte rôtie",
      colour: "red" as const,
      place: ["United States", "California", "Santa Ynez Valley"],
      status: "drink_up" as const,
    };
    const query = cellarFiltersQuery(filters);
    expect(query).toMatch(/^\?q=/);
    expect(parseCellarFilters(Object.fromEntries(new URLSearchParams(query)))).toEqual(filters);
  });

  it("is empty when nothing is narrowed", () => {
    expect(cellarFiltersQuery(NO_FILTERS)).toBe("");
    expect(cellarFiltersQuery({ ...NO_FILTERS, search: "   " })).toBe("");
    expect(parseCellarFilters({})).toEqual(NO_FILTERS);
  });

  it("drops colours and statuses it does not know, and takes the first of a repeated key", () => {
    expect(parseCellarFilters({ colour: "purple", status: "soon", q: ["syrah", "gamay"] })).toEqual({ ...NO_FILTERS, search: "syrah" });
    expect(parseCellarFilters({ status: "none" }).status).toBe("none");
  });

  it("knows when anything is narrowed", () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, search: "  " })).toBe(false);
    expect(hasFilters({ ...NO_FILTERS, status: "none" })).toBe(true);
    expect(hasFilters({ ...NO_FILTERS, place: ["France"] })).toBe(true);
  });

  it("reads an older address that named a country and a region as the same place on the ladder", () => {
    expect(parseCellarFilters({ country: "France", region: "Rhône" }).place).toEqual(["France", "Rhône Valley"]);
    expect(parseCellarFilters({ country: "Italy" }).place).toEqual(["Italy"]);
  });
});

describe("counts", () => {
  it("adds up wines and bottles", () => {
    expect(cellarTotals([wine({ bottles: 3 }), wine({ bottles: 1 }), wine({ bottles: 6 })])).toEqual({ wines: 3, bottles: 10 });
    expect(cellarTotals([])).toEqual({ wines: 0, bottles: 0 });
  });

  it("says one or many", () => {
    expect(countOf(1, "bottle")).toBe("1 bottle");
    expect(countOf(2, "bottle")).toBe("2 bottles");
    expect(countOf(0, "wine")).toBe("0 wines");
  });
});

describe("windowLine", () => {
  const window = { readyFrom: 2024, peak: 2028, drinkBy: 2034 };

  it("says the date that matters for each status, in plain words", () => {
    expect(windowLine("hold", { ...window, readyFrom: 2029 }, 2026)).toEqual({ text: "Ready from 2029", date: "readyFrom" });
    expect(windowLine("ready", window, 2026)).toEqual({ text: "At its best around 2028", date: "peak" });
    expect(windowLine("ready", window, 2031)).toEqual({ text: "Drink by 2034", date: "drinkBy" });
    expect(windowLine("peak", window, 2028)).toEqual({ text: "At its best now", date: "peak" });
    expect(windowLine("drink_up", window, 2034)).toEqual({ text: "Drink by 2034", date: "drinkBy" });
    expect(windowLine("past", window, 2036)).toEqual({ text: "Was best by 2034", date: "drinkBy" });
  });

  it("says nothing when the date is missing or there is no window", () => {
    const none = { readyFrom: null, peak: null, drinkBy: null };
    expect(windowLine(null, none, 2026)).toBeNull();
    expect(windowLine("ready", { ...none, readyFrom: 2020 }, 2026)).toBeNull();
    expect(windowLine("ready", { ...none, readyFrom: 2020, peak: 2022 }, 2026)).toBeNull();
  });
});

describe("groupByStatus", () => {
  it("puts the list under status headings in urgency order, with bottle counts, leaving out empty ones", () => {
    const list = sortByUrgency([
      wine({ id: 1, status: "hold", bottles: 2 }),
      wine({ id: 2, status: null, bottles: 1 }),
      wine({ id: 3, status: "past", bottles: 1 }),
      wine({ id: 4, status: "ready", bottles: 4 }),
      wine({ id: 5, status: "past", bottles: 3 }),
      wine({ id: 6, status: "drink_up", bottles: 1 }),
    ]);
    const groups = groupByStatus(list);
    expect(groups.map((group) => group.status)).toEqual(["past", "drink_up", "ready", "hold", null]);
    expect(groups.map((group) => group.bottles)).toEqual([4, 1, 4, 2, 1]);
    expect(groups[0].wines.map((w) => w.id)).toEqual(list.filter((w) => w.status === "past").map((w) => w.id));
    // Every wine is in exactly one group, in the order given.
    expect(groups.flatMap((group) => group.wines)).toEqual(list);
  });

  it("is empty for an empty list", () => {
    expect(groupByStatus([])).toEqual([]);
  });
});
