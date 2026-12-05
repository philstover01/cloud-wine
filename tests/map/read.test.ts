import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addBottle, addResearch, createWine, getWine, updateBottle } from "@/lib/db";
import { mapPins } from "@/lib/map/pins";
import { mapBottles } from "@/lib/map/read";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

describe("the map's bottles, from the database", () => {
  let temp: TempDatabase;
  beforeEach(() => {
    temp = openTempDatabase();
  });
  afterEach(() => temp.cleanup());

  it("reads every bottle with its wine's point, in the cellar or drunk", () => {
    const { db } = temp;
    const placed = createWine(db, { producer: "Cascina Ventolera", name: "Barolo", vintage: 2016, appellation: "Barolo", country: "Italy", lat: 44.61, lng: 7.94 });
    const unplaced = createWine(db, { producer: "Bodega Sin Lugar", name: "Tinto", vintage: null });
    addBottle(db, { wineId: placed.id });
    const drunk = addBottle(db, { wineId: placed.id });
    updateBottle(db, drunk.id, { status: "consumed", consumedAt: "2026-11-20T12:00:00.000Z" });
    addBottle(db, { wineId: unplaced.id });

    const bottles = mapBottles(db);
    expect(bottles).toHaveLength(3);
    expect(bottles[0]).toEqual({
      wineId: placed.id,
      producer: "Cascina Ventolera",
      name: "Barolo",
      vintage: 2016,
      appellation: "Barolo",
      region: null,
      country: "Italy",
      lat: 44.61,
      lng: 7.94,
      // The table supplies the rungs the wine does not name.
      path: ["Italy", "Piedmont", "Langhe", "Barolo"],
      inCellar: true,
    });
    expect(bottles[1].inCellar).toBe(false);
    expect(bottles[2]).toMatchObject({ wineId: unplaced.id, vintage: null, lat: null, lng: null });

    expect(mapPins(bottles, "cellar").pins.map((pin) => [pin.name, pin.bottles])).toEqual([["Barolo", 1]]);
    expect(mapPins(bottles, "all").pins.map((pin) => [pin.name, pin.bottles])).toEqual([["Barolo", 2]]);
    expect(mapPins(bottles, "cellar").unplaced.bottles).toBe(1);
  });

  it("puts every wine that is simply \"California\" at one shared point, named for the state", () => {
    const { db } = temp;
    // Each found its own producer's point through research; on the map they are one place.
    const first = createWine(db, { producer: "Halden Brook", name: "Estate Red", vintage: 2021, appellation: "California", country: "USA", lat: 35.6, lng: -120.7 });
    const second = createWine(db, { producer: "Lark Hollow", name: "Old Vine Zinfandel", vintage: 2020, region: "California", country: "United States", lat: 38.3, lng: -122.3 });
    const napa = createWine(db, { producer: "Three Lanterns", name: "Cabernet", vintage: 2019, appellation: "Napa Valley", region: "California", country: "United States", lat: 38.5, lng: -122.32 });
    const france = createWine(db, { producer: "Maison Sans Nom", name: "Rouge", vintage: null, country: "France" });
    for (const wine of [first, second, napa, france]) addBottle(db, { wineId: wine.id });

    const bottles = mapBottles(db);
    expect(bottles[0]).toMatchObject({ lat: 37, lng: -120, area: "California" });
    expect(bottles[1]).toMatchObject({ lat: 37, lng: -120, area: "California" });
    expect(bottles[2]).toMatchObject({ lat: 38.5, lng: -122.32 });
    expect(bottles[2]).not.toHaveProperty("area");
    expect(bottles[3]).toMatchObject({ lat: 46.6, lng: 2.4, area: "France" });

    const { pins, unplaced } = mapPins(bottles, "cellar");
    expect(pins.map((pin) => [pin.name, pin.bottles])).toEqual([["California", 2], ["France", 1], ["Napa Valley", 1]]);
    expect(unplaced.bottles).toBe(0);
    // The wines' own points are not changed.
    expect(getWine(db, first.id)).toMatchObject({ lat: 35.6, lng: -120.7 });
    expect(getWine(db, second.id)).toMatchObject({ lat: 38.3, lng: -122.3 });
  });

  it("shows a wine that is simply \"California\" where research says its grapes come from, when the table knows the area", () => {
    const { db } = temp;
    const blend = createWine(db, { producer: "Harbor Light Cellars", name: "Coastline", vintage: 2021, appellation: "California", country: "USA" });
    const plain = createWine(db, { producer: "Halden Brook", name: "Estate Red", vintage: 2021, appellation: "California", country: "USA" });
    const unknown = createWine(db, { producer: "Lark Hollow", name: "Red", vintage: 2020, appellation: "California", country: "USA" });
    for (const wine of [blend, plain, unknown]) addBottle(db, { wineId: wine.id });
    const research = { rung: 3 as const, confidence: "low" as const, reason: "A blend." };
    addResearch(db, { wineId: blend.id, ...research, grapeSources: [{ area: "Nowhere Known", source: null }, { area: "Sonoma County", source: null }] });
    addResearch(db, { wineId: unknown.id, ...research, grapeSources: [{ area: "Nowhere Known", source: null }] });

    const [first, second, third] = mapBottles(db);
    expect(first).toMatchObject({ lat: 38.5, lng: -122.85, area: "Sonoma County", path: ["United States", "California"] });
    expect(second).toMatchObject({ lat: 37, lng: -120, area: "California" });
    expect(third).toMatchObject({ lat: 37, lng: -120, area: "California" });
  });

  it("is empty for an empty database", () => {
    expect(mapBottles(temp.db)).toEqual([]);
  });
});
