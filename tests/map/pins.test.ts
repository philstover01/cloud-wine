import { describe, expect, it } from "vitest";
import {
  type MapPin,
  groupLabel,
  groupPins,
  mapPins,
  mapScopeQuery,
  parseMapScope,
  pinBounds,
} from "@/lib/map/pins";
import { SAMPLE_BOTTLES, bottle } from "./sample";

const summary = (pins: MapPin[]) => pins.map((pin) => `${pin.name} ${pin.bottles}`);

describe("pins for the map", () => {
  it("makes one pin per place, counting the bottles in the cellar, most bottles first", () => {
    const { pins } = mapPins(SAMPLE_BOTTLES, "cellar");
    expect(summary(pins)).toEqual(["Barolo 3", "Barbaresco 2", "Barossa Valley 1"]);
    expect(pins[0]).toMatchObject({ id: "44.6100,7.9400", lat: 44.61, lng: 7.94 });
  });

  it("shows the cellar unless asked for everything", () => {
    expect(mapPins(SAMPLE_BOTTLES)).toEqual(mapPins(SAMPLE_BOTTLES, "cellar"));
  });

  it("counts every bottle ever logged when asked, drunk ones too", () => {
    const { pins } = mapPins(SAMPLE_BOTTLES, "all");
    expect(summary(pins)).toEqual(["Barolo 4", "Barbaresco 2", "Barossa Valley 2", "Sancerre 1"]);
  });

  it("never counts a drunk bottle in the cellar, and gives a wine with none left no pin", () => {
    const { pins } = mapPins(SAMPLE_BOTTLES, "cellar");
    expect(pins.some((pin) => pin.name === "Sancerre")).toBe(false);
    const total = pins.reduce((sum, pin) => sum + pin.bottles, 0);
    expect(total).toBe(SAMPLE_BOTTLES.filter((b) => b.inCellar && b.lat !== null).length);
  });

  it("lists the wines at a pin, A to Z, each with its own bottle count", () => {
    const [barolo] = mapPins(SAMPLE_BOTTLES, "all").pins;
    expect(barolo.wines).toEqual([
      { wineId: 1, producer: "Cascina Ventolera", name: "Barolo", vintage: 2016, bottles: 3 },
      { wineId: 2, producer: "Cascina Ventolera", name: "Barolo Bricco", vintage: 2015, bottles: 1 },
    ]);
    expect(barolo.wines.reduce((sum, wine) => sum + wine.bottles, 0)).toBe(barolo.bottles);
  });

  it("names a pin by appellation, then region, then country", () => {
    const at = { lat: 10, lng: 10 };
    expect(mapPins([bottle({ ...at, appellation: "Barolo", region: "Piedmont", country: "Italy" })]).pins[0].name).toBe("Barolo");
    expect(mapPins([bottle({ ...at, region: "Piedmont", country: "Italy" })]).pins[0].name).toBe("Piedmont");
    expect(mapPins([bottle({ ...at, country: "Italy" })]).pins[0].name).toBe("Italy");
    expect(mapPins([bottle({ ...at, appellation: "  " })]).pins[0].name).toBe("Somewhere without a name");
  });

  it("uses the name most bottles at the point go by, and treats spellings alike as one", () => {
    const at = { lat: 45.48, lng: 4.81 };
    const { pins } = mapPins([
      bottle({ ...at, wineId: 1, appellation: "Cote Rotie" }),
      bottle({ ...at, wineId: 2, appellation: "Côte-Rôtie" }),
      bottle({ ...at, wineId: 3, appellation: "Côte-Rôtie" }),
      bottle({ ...at, wineId: 4, appellation: "Ampuis" }),
    ]);
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({ name: "Cote Rotie", bottles: 4 });
    expect(pins[0].wines).toHaveLength(4);
  });

  it("keeps wines without a point apart, never drops them", () => {
    const { pins, unplaced } = mapPins(SAMPLE_BOTTLES, "cellar");
    expect(unplaced).toEqual({
      bottles: 1,
      wines: [{ wineId: 6, producer: "Bodega Sin Lugar", name: "Tinto", vintage: 2018, bottles: 1 }],
    });
    const placed = pins.reduce((sum, pin) => sum + pin.bottles, 0);
    expect(placed + unplaced.bottles).toBe(SAMPLE_BOTTLES.filter((b) => b.inCellar).length);
  });

  it("treats half a point or an impossible one as no point", () => {
    const { pins, unplaced } = mapPins([
      bottle({ wineId: 1, lat: 44, lng: null }),
      bottle({ wineId: 2, lat: 120, lng: 10 }),
      bottle({ wineId: 3, lat: Number.NaN, lng: 10 }),
      bottle({ wineId: 4, lat: 0, lng: 0 }),
    ]);
    expect(pins.map((pin) => pin.wines[0].wineId)).toEqual([4]);
    expect(unplaced.bottles).toBe(3);
  });

  it("has nothing to show for an empty cellar", () => {
    expect(mapPins([], "all")).toEqual({ pins: [], unplaced: { wines: [], bottles: 0 } });
    expect(mapPins([bottle({ lat: 1, lng: 1, inCellar: false })], "cellar").pins).toEqual([]);
  });
});

describe("marks that would overlap", () => {
  const { pins } = mapPins(SAMPLE_BOTTLES, "all");

  it("are merged when the map is far out, with their bottles added up", () => {
    const groups = groupPins(pins, 2);
    // Barolo, Barbaresco and Sancerre are one mark on a map of the world; Australia is on its own.
    expect(groups.map((group) => [group.pins.map((pin) => pin.name), group.bottles])).toEqual([
      [["Barolo", "Barbaresco", "Sancerre"], 7],
      [["Barossa Valley"], 2],
    ]);
    // The biggest pin gives the mark its position.
    expect(groups[0]).toMatchObject({ id: pins[0].id, lat: 44.61, lng: 7.94 });
  });

  it("come apart as the map goes in", () => {
    expect(groupPins(pins, 5).map((group) => group.pins.map((pin) => pin.name))).toEqual([
      ["Barolo", "Barbaresco"],
      ["Barossa Valley"],
      ["Sancerre"],
    ]);
    expect(groupPins(pins, 11).every((group) => group.pins.length === 1)).toBe(true);
  });

  it("never lose a bottle or a place at any zoom", () => {
    for (let zoom = 0; zoom <= 11; zoom += 0.5) {
      const groups = groupPins(pins, zoom);
      expect(groups.reduce((sum, group) => sum + group.bottles, 0)).toBe(9);
      expect(groups.flatMap((group) => group.pins.map((pin) => pin.id)).sort()).toEqual(pins.map((pin) => pin.id).sort());
    }
  });

  it("say what they stand for", () => {
    const [merged, alone] = groupPins(pins, 2);
    expect(groupLabel(merged)).toBe("3 places: 7 bottles");
    expect(groupLabel(alone)).toBe("Barossa Valley: 2 bottles of 1 wine");
    expect(groupLabel(groupPins(mapPins(SAMPLE_BOTTLES, "cellar").pins, 11)[2])).toBe("Barossa Valley: 1 bottle of 1 wine");
  });
});

describe("the box that holds the pins", () => {
  it("runs west and south to east and north", () => {
    expect(pinBounds(mapPins(SAMPLE_BOTTLES, "all").pins)).toEqual([
      [2.84, -34.53],
      [138.95, 47.33],
    ]);
    expect(pinBounds([{ lat: 1, lng: 2 }])).toEqual([
      [2, 1],
      [2, 1],
    ]);
    expect(pinBounds([])).toBeNull();
  });
});

describe("what to show, in the page address", () => {
  it("is the cellar unless the address says everything", () => {
    expect(parseMapScope({})).toBe("cellar");
    expect(parseMapScope({ show: "all" })).toBe("all");
    expect(parseMapScope({ show: ["all", "cellar"] })).toBe("all");
    expect(parseMapScope({ show: "drunk" })).toBe("cellar");
  });

  it("round-trips", () => {
    expect(mapScopeQuery("cellar")).toBe("");
    expect(mapScopeQuery("all")).toBe("?show=all");
    expect(parseMapScope(Object.fromEntries(new URLSearchParams(mapScopeQuery("all"))))).toBe("all");
  });
});
