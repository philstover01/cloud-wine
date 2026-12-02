// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WineDetails } from "@/lib/ai/types";
import { findMatchingWine, saveConfirmedBottle } from "@/lib/cellar/confirm";
import { createWine, listBottles, listPhotos, listWines, updateBottle } from "@/lib/db";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const barolo: WineDetails = {
  producer: "Castello Vennaro",
  name: "Rocche Alte",
  vintage: 2016,
  appellation: "Barolo",
  region: "Piedmont",
  country: "Italy",
  grapes: ["Nebbiolo"],
  colour: "red",
  style: "still",
};

describe("saving a confirmed label", () => {
  it("creates the wine and its first bottle when the wine is new", () => {
    const saved = saveConfirmedBottle(temp.db, { wine: barolo, photoPath: "photos/2026/a.jpg" }, tickingClock());

    expect(saved.matched).toBe(false);
    expect(saved.alreadySaved).toBe(false);
    expect(saved.bottlesInCellar).toBe(1);
    expect(saved.wine).toMatchObject({ ...barolo });
    expect(saved.bottle).toMatchObject({ wineId: saved.wine.id, status: "in_cellar" });
    expect(listWines(temp.db)).toHaveLength(1);
    expect(listPhotos(temp.db, saved.bottle.id).map((p) => p.path)).toEqual(["photos/2026/a.jpg"]);
  });

  it("adds a bottle to the existing wine when the details match", () => {
    const first = saveConfirmedBottle(temp.db, { wine: barolo, photoPath: "photos/2026/a.jpg" });
    const second = saveConfirmedBottle(temp.db, {
      // Typed a little differently, and with other details changed: still the same wine.
      wine: { ...barolo, producer: "castello  vennaro", name: "Rocche Alte.", region: null, grapes: [] },
      photoPath: "photos/2026/b.jpg",
    });

    expect(second.matched).toBe(true);
    expect(second.wine.id).toBe(first.wine.id);
    expect(second.bottle.id).not.toBe(first.bottle.id);
    expect(second.bottlesInCellar).toBe(2);
    expect(listWines(temp.db)).toHaveLength(1);
    expect(listBottles(temp.db, { wineId: first.wine.id })).toHaveLength(2);
    // The wine already on the list is left as it was.
    expect(second.wine).toMatchObject({ producer: "Castello Vennaro", region: "Piedmont", grapes: ["Nebbiolo"] });
  });

  it("treats another vintage, or non-vintage, as a different wine", () => {
    saveConfirmedBottle(temp.db, { wine: barolo });
    const other = saveConfirmedBottle(temp.db, { wine: { ...barolo, vintage: 2017 } });
    const nv = saveConfirmedBottle(temp.db, { wine: { ...barolo, vintage: null } });
    const nvAgain = saveConfirmedBottle(temp.db, { wine: { ...barolo, vintage: null } });

    expect(other.matched).toBe(false);
    expect(nv.matched).toBe(false);
    expect(nvAgain.matched).toBe(true);
    expect(nvAgain.wine.id).toBe(nv.wine.id);
    expect(listWines(temp.db)).toHaveLength(3);
  });

  it("treats another producer or another name as a different wine", () => {
    saveConfirmedBottle(temp.db, { wine: barolo });
    expect(saveConfirmedBottle(temp.db, { wine: { ...barolo, name: "Rocche Basse" } }).matched).toBe(false);
    expect(saveConfirmedBottle(temp.db, { wine: { ...barolo, producer: "Castello Vennari" } }).matched).toBe(false);
  });

  it("counts only bottles still in the cellar", () => {
    const first = saveConfirmedBottle(temp.db, { wine: barolo });
    updateBottle(temp.db, first.bottle.id, { status: "consumed", consumedAt: "2026-12-01T00:00:00.000Z" });
    const second = saveConfirmedBottle(temp.db, { wine: barolo });
    expect(second.matched).toBe(true);
    expect(second.bottlesInCellar).toBe(1);
  });

  it("does not add a second bottle when the same photo is saved twice", () => {
    const first = saveConfirmedBottle(temp.db, { wine: barolo, photoPath: "photos/2026/a.jpg" });
    const again = saveConfirmedBottle(temp.db, { wine: barolo, photoPath: "photos/2026/a.jpg" });

    expect(again.alreadySaved).toBe(true);
    expect(again.matched).toBe(false);
    expect(again.bottle.id).toBe(first.bottle.id);
    expect(listBottles(temp.db)).toHaveLength(1);
    expect(listPhotos(temp.db, first.bottle.id)).toHaveLength(1);
  });

  it("saves nothing when part of the save fails", () => {
    const broken = { ...barolo, colour: "purple" } as unknown as WineDetails;
    expect(() => saveConfirmedBottle(temp.db, { wine: broken, photoPath: "photos/2026/a.jpg" })).toThrow();
    expect(listWines(temp.db)).toHaveLength(0);
    expect(listBottles(temp.db)).toHaveLength(0);
  });

  it("matches the oldest wine when the list already holds duplicates", () => {
    const older = createWine(temp.db, barolo);
    createWine(temp.db, barolo);
    expect(findMatchingWine(temp.db, barolo)?.id).toBe(older.id);
    expect(findMatchingWine(temp.db, { ...barolo, vintage: 1999 })).toBeUndefined();
  });
});
