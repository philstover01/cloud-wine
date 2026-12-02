// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WineDetails } from "@/lib/ai/types";
import { saveConfirmedBottle } from "@/lib/cellar/confirm";
import { addBottlesByHand, editWine, setBottlesInCellar } from "@/lib/cellar/manual";
import { getWine, listBottles, listPhotos, listWines, updateBottle } from "@/lib/db";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

// Original sample wines; none of these is a real producer.
const syrah: WineDetails = {
  producer: "Domaine des Hirondelles",
  name: "Les Terrasses",
  vintage: 2019,
  appellation: "Crozes-Hermitage",
  region: "Rhône",
  country: "France",
  grapes: ["Syrah"],
  colour: "red",
  style: "still",
};
const riesling: WineDetails = {
  producer: "Weingut Falkenstein Brüder",
  name: "Schieferlay Kabinett",
  vintage: 2021,
  appellation: null,
  region: "Mosel",
  country: "Germany",
  grapes: ["Riesling"],
  colour: "white",
  style: null,
};

let temp: TempDatabase;
let clock: () => Date;
beforeEach(() => {
  temp = openTempDatabase();
  clock = tickingClock();
});
afterEach(() => temp.cleanup());

const inCellar = (wineId: number) => listBottles(temp.db, { wineId, status: "in_cellar" });

describe("adding by hand", () => {
  it("creates the wine with as many bottles as asked, and no photo", () => {
    const added = addBottlesByHand(temp.db, { wine: syrah, quantity: 3 }, clock);

    expect(added).toMatchObject({ matched: false, added: 3, bottlesInCellar: 3 });
    expect(listWines(temp.db)).toHaveLength(1);
    expect(added.wine).toMatchObject(syrah);
    const bottles = inCellar(added.wine.id);
    expect(bottles).toHaveLength(3);
    for (const bottle of bottles) expect(listPhotos(temp.db, bottle.id)).toEqual([]);
  });

  it("adds to a wine already on the list, however it was typed", () => {
    const first = saveConfirmedBottle(temp.db, { wine: syrah, photoPath: "photos/2026/a.jpg" }, clock);
    const added = addBottlesByHand(
      temp.db,
      { wine: { ...syrah, producer: "domaine des hirondelles", name: "LES TERRASSES", region: null }, quantity: 2 },
      clock,
    );

    expect(added).toMatchObject({ matched: true, added: 2, bottlesInCellar: 3 });
    expect(added.wine.id).toBe(first.wine.id);
    expect(listWines(temp.db)).toHaveLength(1);
    // A match leaves the details already on the list alone.
    expect(getWine(temp.db, first.wine.id)).toMatchObject({ producer: syrah.producer, region: "Rhône" });
  });

  it("keeps a different vintage as a different wine", () => {
    addBottlesByHand(temp.db, { wine: syrah, quantity: 1 }, clock);
    const other = addBottlesByHand(temp.db, { wine: { ...syrah, vintage: 2020 }, quantity: 1 }, clock);
    expect(other.matched).toBe(false);
    expect(listWines(temp.db)).toHaveLength(2);
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses a quantity of %s and adds nothing", (quantity) => {
    expect(() => addBottlesByHand(temp.db, { wine: syrah, quantity }, clock)).toThrow(RangeError);
    expect(listWines(temp.db)).toEqual([]);
  });
});

describe("editing a wine", () => {
  it("changes any field and leaves the bottles alone", () => {
    const { wine } = addBottlesByHand(temp.db, { wine: syrah, quantity: 2 }, clock);
    const changed: WineDetails = {
      producer: "Domaine des Hirondelles Père et Fils",
      name: "Les Terrasses Vieilles Vignes",
      vintage: null,
      appellation: "Saint-Joseph",
      region: "Northern Rhône",
      country: "France",
      grapes: ["Syrah", "Viognier"],
      colour: "rose",
      style: "sparkling",
    };

    const edited = editWine(temp.db, wine.id, { wine: changed }, clock);

    expect(edited).toMatchObject({ ok: true, bottlesInCellar: 2 });
    const stored = getWine(temp.db, wine.id)!;
    expect(stored).toMatchObject(changed);
    expect(stored.createdAt).toBe(wine.createdAt);
    expect(stored.updatedAt > wine.updatedAt).toBe(true);
    expect(inCellar(wine.id)).toHaveLength(2);
  });

  it("allows respelling the wine it already is", () => {
    const { wine } = addBottlesByHand(temp.db, { wine: syrah, quantity: 1 }, clock);
    const edited = editWine(temp.db, wine.id, { wine: { ...syrah, producer: "DOMAINE DES HIRONDELLES" } }, clock);
    expect(edited.ok).toBe(true);
    expect(getWine(temp.db, wine.id)!.producer).toBe("DOMAINE DES HIRONDELLES");
  });

  it("refuses to turn a wine into another one on the list, and changes nothing", () => {
    const first = addBottlesByHand(temp.db, { wine: syrah, quantity: 1 }, clock).wine;
    const second = addBottlesByHand(temp.db, { wine: riesling, quantity: 2 }, clock).wine;

    const edited = editWine(
      temp.db,
      second.id,
      { wine: { ...riesling, producer: "domaine des hirondelles", name: "les terrasses", vintage: 2019 }, bottlesInCellar: 9 },
      clock,
    );

    expect(edited).toMatchObject({ ok: false, reason: "duplicate" });
    if (!edited.ok && edited.reason === "duplicate") expect(edited.other.id).toBe(first.id);
    expect(getWine(temp.db, second.id)).toEqual(second);
    expect(inCellar(second.id)).toHaveLength(2);
  });

  it("says when the wine is not on the list", () => {
    expect(editWine(temp.db, 404, { wine: syrah, bottlesInCellar: 2 }, clock)).toEqual({ ok: false, reason: "not-found" });
    expect(listWines(temp.db)).toEqual([]);
    expect(listBottles(temp.db)).toEqual([]);
  });

  it("changes the details and the count together", () => {
    const { wine } = addBottlesByHand(temp.db, { wine: syrah, quantity: 1 }, clock);
    const edited = editWine(temp.db, wine.id, { wine: { ...syrah, vintage: 2018 }, bottlesInCellar: 4 }, clock);
    expect(edited).toMatchObject({ ok: true, bottlesInCellar: 4 });
    expect(getWine(temp.db, wine.id)!.vintage).toBe(2018);
  });
});

describe("changing the quantity", () => {
  it("raises the count by adding bottles", () => {
    const { wine } = addBottlesByHand(temp.db, { wine: syrah, quantity: 1 }, clock);
    expect(editWine(temp.db, wine.id, { bottlesInCellar: 6 }, clock)).toMatchObject({ ok: true, bottlesInCellar: 6 });
    expect(inCellar(wine.id)).toHaveLength(6);
  });

  it("leaves everything alone when the count is unchanged", () => {
    const { wine } = addBottlesByHand(temp.db, { wine: syrah, quantity: 2 }, clock);
    const before = inCellar(wine.id);
    setBottlesInCellar(temp.db, wine.id, 2, clock);
    expect(inCellar(wine.id)).toEqual(before);
  });

  it("lowers the count by removing the newest bottles, keeping photographed ones longest", () => {
    const photographed = saveConfirmedBottle(temp.db, { wine: syrah, photoPath: "photos/2026/a.jpg" }, clock);
    const wineId = photographed.wine.id;
    addBottlesByHand(temp.db, { wine: syrah, quantity: 3 }, clock);
    const [, oldestTyped] = inCellar(wineId);

    setBottlesInCellar(temp.db, wineId, 2, clock);
    expect(inCellar(wineId).map((b) => b.id)).toEqual([photographed.bottle.id, oldestTyped.id]);

    setBottlesInCellar(temp.db, wineId, 1, clock);
    expect(inCellar(wineId).map((b) => b.id)).toEqual([photographed.bottle.id]);
    expect(listPhotos(temp.db, photographed.bottle.id)).toHaveLength(1);

    setBottlesInCellar(temp.db, wineId, 0, clock);
    expect(inCellar(wineId)).toEqual([]);
    // The wine stays on the list with no bottles.
    expect(getWine(temp.db, wineId)).toBeDefined();
  });

  it("never touches bottles that have been drunk", () => {
    const { wine } = addBottlesByHand(temp.db, { wine: syrah, quantity: 3 }, clock);
    const [drunk] = inCellar(wine.id);
    updateBottle(temp.db, drunk.id, { status: "consumed", consumedAt: "2026-11-30T20:00:00.000Z", rating: 4 });

    setBottlesInCellar(temp.db, wine.id, 0, clock);

    expect(listBottles(temp.db, { wineId: wine.id })).toEqual([
      expect.objectContaining({ id: drunk.id, status: "consumed", rating: 4 }),
    ]);
    setBottlesInCellar(temp.db, wine.id, 2, clock);
    expect(inCellar(wine.id)).toHaveLength(2);
    expect(listBottles(temp.db, { wineId: wine.id })).toHaveLength(3);
  });

  it("only changes the wine it was asked about", () => {
    const a = addBottlesByHand(temp.db, { wine: syrah, quantity: 2 }, clock).wine;
    const b = addBottlesByHand(temp.db, { wine: riesling, quantity: 2 }, clock).wine;
    setBottlesInCellar(temp.db, a.id, 0, clock);
    expect(inCellar(b.id)).toHaveLength(2);
  });

  it.each([-1, 2.5, Number.NaN])("refuses a count of %s", (quantity) => {
    const { wine } = addBottlesByHand(temp.db, { wine: syrah, quantity: 2 }, clock);
    expect(() => setBottlesInCellar(temp.db, wine.id, quantity, clock)).toThrow(RangeError);
    expect(inCellar(wine.id)).toHaveLength(2);
  });
});
