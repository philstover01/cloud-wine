import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addBottle, createWine, updateBottle } from "@/lib/db";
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
      inCellar: true,
    });
    expect(bottles[1].inCellar).toBe(false);
    expect(bottles[2]).toMatchObject({ wineId: unplaced.id, vintage: null, lat: null, lng: null });

    expect(mapPins(bottles, "cellar").pins.map((pin) => [pin.name, pin.bottles])).toEqual([["Barolo", 1]]);
    expect(mapPins(bottles, "all").pins.map((pin) => [pin.name, pin.bottles])).toEqual([["Barolo", 2]]);
    expect(mapPins(bottles, "cellar").unplaced.bottles).toBe(1);
  });

  it("is empty for an empty database", () => {
    expect(mapBottles(temp.db)).toEqual([]);
  });
});
