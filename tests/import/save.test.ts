// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addBottlesByHand } from "@/lib/cellar/manual";
import { listBottles, listWines, updateWine } from "@/lib/db";
import { readImport } from "@/lib/import/read";
import { checkImport, saveImport } from "@/lib/import/save";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

const sample = (name: string) => fs.readFileSync(path.join(__dirname, "samples", name), "utf8");
const winesIn = (text: string) => {
  const result = readImport(text, { currentYear: 2026 });
  if (!result.ok) throw new Error(result.error);
  return result.wines;
};

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const inCellar = () => listBottles(temp.db, { status: "in_cellar" }).length;

describe("bringing a file in", () => {
  it("adds every wine and bottle of a CellarTracker export to an empty cellar", () => {
    const wines = winesIn(sample("cellartracker.csv"));
    expect(checkImport(temp.db, wines).every((wine) => wine.listed === null)).toBe(true);

    const result = saveImport(temp.db, wines, {}, tickingClock());
    expect(result).toMatchObject({ newWines: 5, bottles: 14, leftAlone: 0 });
    expect(result.saved.every((one) => !one.matched)).toBe(true);
    expect(listWines(temp.db)).toHaveLength(5);
    expect(inCellar()).toBe(14);
    expect(listBottles(temp.db, { status: "consumed" })).toHaveLength(0);
  });

  it("finds the wines already on the list and leaves them alone, so a second go adds nothing", () => {
    const wines = winesIn(sample("cellartracker.csv"));
    saveImport(temp.db, wines);

    const checked = checkImport(temp.db, wines);
    expect(checked.every((wine) => wine.listed !== null)).toBe(true);
    expect(checked.find((wine) => wine.wine.producer === "Castello Vennaro")?.listed?.bottlesInCellar).toBe(6);

    const again = saveImport(temp.db, wines);
    expect(again).toMatchObject({ newWines: 0, bottles: 0, leftAlone: 5, saved: [] });
    expect(listWines(temp.db)).toHaveLength(5);
    expect(inCellar()).toBe(14);
  });

  it("matches a wine typed in earlier with another spelling", () => {
    const typed = addBottlesByHand(temp.db, {
      quantity: 1,
      wine: {
        producer: "hollow creek estate",
        name: "PINOT NOIR",
        vintage: 2021,
        appellation: null,
        region: null,
        country: null,
        grapes: [],
        colour: null,
        style: null,
      },
    });
    const wines = winesIn(sample("invintory.csv"));
    const checked = checkImport(temp.db, wines);
    expect(checked.filter((wine) => wine.listed).map((wine) => wine.listed)).toEqual([{ wineId: typed.wine.id, bottlesInCellar: 1 }]);

    const result = saveImport(temp.db, wines);
    expect(result).toMatchObject({ newWines: 3, bottles: 3, leftAlone: 1 });
    expect(listBottles(temp.db, { wineId: typed.wine.id })).toHaveLength(1);
  });

  it("adds bottles to wines already on the list when asked to", () => {
    const wines = winesIn(sample("invintory-by-label.csv"));
    saveImport(temp.db, wines);
    const result = saveImport(temp.db, wines, { addToListed: true });
    expect(result).toMatchObject({ newWines: 0, bottles: 4, leftAlone: 0 });
    expect(result.saved.every((one) => one.matched)).toBe(true);
    expect(listWines(temp.db)).toHaveLength(2);
    expect(inCellar()).toBe(8);
  });

  it("saves all of it or none of it", () => {
    const wines = winesIn(sample("invintory.csv"));
    const broken = [...wines, { ...wines[0], wine: { ...wines[0].wine, name: "Another", colour: "purple" as never } }];
    expect(() => saveImport(temp.db, broken)).toThrow();
    expect(listWines(temp.db)).toHaveLength(0);
    expect(inCellar()).toBe(0);
  });

  it("gives each new wine its place on the map from the table of places", () => {
    for (const name of ["cellartracker.csv", "invintory.csv", "invintory-by-label.csv"]) {
      saveImport(temp.db, winesIn(sample(name)), {}, tickingClock());
    }
    const point = (producer: string) => {
      const wine = listWines(temp.db).find((one) => one.producer === producer);
      return wine && { lat: wine.lat, lng: wine.lng };
    };
    // By appellation, by region when the file has no appellation, and from either app's file.
    expect(point("Domaine Vauclair-Morin")).toEqual({ lat: 47.23, lng: 4.97 });
    expect(point("Weingut Lindenhof")).toEqual({ lat: 50, lng: 8 });
    expect(point("Bodega Cerro Blanco")).toEqual({ lat: -32.89, lng: -68.85 });
    expect(point("Ktima Aspros Lofos")).toEqual({ lat: 36.4, lng: 25.45 });
    // Every wine in the sample files comes from a place the table has.
    expect(listWines(temp.db).filter((wine) => wine.lat === null || wine.lng === null)).toEqual([]);
  });

  it("leaves a wine from a place the table does not have without a point", () => {
    const [known] = winesIn(sample("cellartracker.csv"));
    const unknown = {
      ...known,
      wine: { ...known.wine, producer: "Vinarija Tiha Voda", appellation: "Nowhere-sur-Mer", region: null, country: null },
    };
    saveImport(temp.db, [known, unknown]);
    const saved = listWines(temp.db).find((wine) => wine.producer === "Vinarija Tiha Voda");
    expect(saved).toMatchObject({ lat: null, lng: null });
  });

  it("does not move a wine that was already on the list", () => {
    const wines = winesIn(sample("cellartracker.csv"));
    saveImport(temp.db, wines);
    const listed = listWines(temp.db).find((wine) => wine.producer === "Domaine Vauclair-Morin")!;
    updateWine(temp.db, listed.id, { lat: 1, lng: 2 });
    saveImport(temp.db, wines, { addToListed: true });
    expect(listWines(temp.db).find((wine) => wine.id === listed.id)).toMatchObject({ lat: 1, lng: 2 });
  });
});
