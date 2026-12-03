// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AiProvider, ResearchResult, WineDetails } from "@/lib/ai";
import { createStubProvider } from "@/lib/ai/stub";
import { saveConfirmedBottle } from "@/lib/cellar/confirm";
import { addBottlesByHand, editWine } from "@/lib/cellar/manual";
import { createWine, getWine, updateWine } from "@/lib/db";
import { placeWine, placeWinesFromTable, researchedPointFor } from "@/lib/origins/place";
import { researchAndStore } from "@/lib/research/pipeline";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

// Original sample wines; not real producers.
const staRita: WineDetails = {
  producer: "Marlowe Sisters",
  name: "Hilltop Pinot Noir",
  vintage: 2021,
  appellation: "Sta. Rita Hills",
  region: "California",
  country: "United States",
  grapes: ["Pinot Noir"],
  colour: "red",
  style: "still",
};
/** A place the bundled table does not have. */
const offTheTable: WineDetails = {
  producer: "Quinta da Garça Azul",
  name: "Encosta Tinto",
  vintage: 2020,
  appellation: "Vale Inventado",
  region: "Serra Inventada",
  country: "Portugal",
  grapes: [],
  colour: "red",
  style: "still",
};

const point = (wineId: number) => {
  const wine = getWine(temp.db, wineId)!;
  return { lat: wine.lat, lng: wine.lng };
};

const stub = createStubProvider();
/** A provider whose research gives this origin. */
function providerWithOrigin(origin: ResearchResult["origin"]): AiProvider {
  return { ...stub, researchWine: async (wine) => ({ ...(await stub.researchWine(wine)), origin }) };
}

describe("a wine's point on the map", () => {
  it("is stored from the table when a confirmed label makes a new wine", () => {
    const saved = saveConfirmedBottle(temp.db, { wine: staRita, photoPath: "photos/2026/a.jpg" });
    expect(saved.wine).toMatchObject({ lat: 34.65, lng: -120.25 });
    expect(point(saved.wine.id)).toEqual({ lat: 34.65, lng: -120.25 });
  });

  it("is stored from the table when a wine is typed in, by another spelling too", () => {
    const added = addBottlesByHand(temp.db, {
      wine: { ...staRita, appellation: "Santa Rita Hills AVA", country: "USA" },
      quantity: 2,
    });
    expect(point(added.wine.id)).toEqual({ lat: 34.65, lng: -120.25 });
  });

  it("is left empty when the table does not have the place", () => {
    const saved = saveConfirmedBottle(temp.db, { wine: offTheTable });
    expect(point(saved.wine.id)).toEqual({ lat: null, lng: null });
  });

  it("is not changed on a wine already on the list when another bottle is added", () => {
    const first = saveConfirmedBottle(temp.db, { wine: offTheTable });
    updateWine(temp.db, first.wine.id, { lat: 41.1, lng: -7.3 });
    const second = saveConfirmedBottle(temp.db, { wine: { ...offTheTable, appellation: "Douro" } });
    expect(second.matched).toBe(true);
    expect(point(first.wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });
});

describe("editing a wine's place", () => {
  it("moves the point to the new place when the table has it", () => {
    const { wine } = saveConfirmedBottle(temp.db, { wine: staRita });
    const edited = editWine(temp.db, wine.id, { wine: { ...staRita, appellation: "Russian River Valley" } });
    expect(edited).toMatchObject({ ok: true, wine: { lat: 38.48, lng: -122.9 } });
  });

  it("gives a point to a wine that had none once its place is one the table has", () => {
    const { wine } = saveConfirmedBottle(temp.db, { wine: offTheTable });
    editWine(temp.db, wine.id, { wine: { ...offTheTable, appellation: "Douro", region: "Douro" } });
    expect(point(wine.id)).toEqual({ lat: 41.16, lng: -7.55 });
  });

  it("clears the point when the place changes to one the table does not have", () => {
    const { wine } = saveConfirmedBottle(temp.db, { wine: staRita });
    editWine(temp.db, wine.id, { wine: { ...staRita, appellation: "Vale Inventado", region: null, country: "Portugal" } });
    expect(point(wine.id)).toEqual({ lat: null, lng: null });
  });

  it("keeps a researched point when the edit leaves the place as it was", () => {
    const { wine } = saveConfirmedBottle(temp.db, { wine: offTheTable });
    updateWine(temp.db, wine.id, { lat: 41.1, lng: -7.3 });
    editWine(temp.db, wine.id, { wine: { ...offTheTable, name: "Encosta Tinto Reserva", appellation: "vale inventado" } });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });

  it("leaves the point alone when only the number of bottles changes", () => {
    const { wine } = saveConfirmedBottle(temp.db, { wine: staRita });
    editWine(temp.db, wine.id, { bottlesInCellar: 3 });
    expect(point(wine.id)).toEqual({ lat: 34.65, lng: -120.25 });
  });
});

describe("research as the fallback", () => {
  it("stores the research's point on a wine the table could not place", async () => {
    const wine = createWine(temp.db, offTheTable);
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 41.1, lng: -7.3, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });

  it("prefers the table to the research", async () => {
    // Saved before the table existed, so it has no point yet.
    const wine = createWine(temp.db, staRita);
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 10, lng: 10, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: 34.65, lng: -120.25 });
  });

  it("leaves a point that is already there", async () => {
    const wine = createWine(temp.db, { ...offTheTable, lat: 41.1, lng: -7.3 });
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 10, lng: 10, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });

  it("stores nothing when the research has no point, or an impossible one", async () => {
    const wine = createWine(temp.db, offTheTable);
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin(null) });
    expect(point(wine.id)).toEqual({ lat: null, lng: null });
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 144, lng: 7, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: null, lng: null });
  });

  it("still stores the research itself", async () => {
    const wine = createWine(temp.db, offTheTable);
    const stored = await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 41.1, lng: -7.3, basis: "appellation" }) });
    expect(stored).toMatchObject({ wineId: wine.id, rung: 4 });
  });
});

describe("a wine whose place is a whole state or country", () => {
  // Original sample wines; not real producers.
  const california: WineDetails = { ...staRita, name: "State Red", appellation: "California", region: null };
  const wholeCountry: WineDetails = { ...offTheTable, name: "Tinto da Casa", appellation: null, region: null };
  const vinDeFrance: WineDetails = { ...offTheTable, name: "Rouge de Soif", appellation: "Vin de France", region: null, country: "France" };

  it("takes the table's point for the area, whatever the research found", async () => {
    const wine = createWine(temp.db, california);
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 36.78, lng: -119.42, basis: "producer" }) });
    expect(point(wine.id)).toEqual({ lat: 37, lng: -120 });
  });

  it("is placed from the table with the stub, which gives no point for a wine it does not know", async () => {
    const stub = createStubProvider();
    expect(await stub.researchWine(california)).toMatchObject({ origin: null, sources: [] });
    const wine = createWine(temp.db, california);
    await researchAndStore(temp.db, wine.id, { provider: stub });
    expect(point(wine.id)).toEqual({ lat: 37, lng: -120 });
  });

  it.each([wholeCountry, vinDeFrance])("does not take the middle of the area from research ($name)", async (details) => {
    const wine = createWine(temp.db, details);
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 39.5, lng: -8, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: null, lng: null });
  });

  it.each(["producer", "region"] as const)("takes the %s's location from research when the table has no point", async (basis) => {
    const wine = createWine(temp.db, wholeCountry);
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 41.1, lng: -7.3, basis }) });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });

  it("takes any wine-related point when the wine names no place at all", async () => {
    const wine = createWine(temp.db, { ...wholeCountry, country: null });
    await researchAndStore(temp.db, wine.id, { provider: providerWithOrigin({ lat: 41.1, lng: -7.3, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });

  it("says which points may stand for a wine", () => {
    const centre = { lat: 39.5, lng: -8, basis: "appellation" } as const;
    expect(researchedPointFor(wholeCountry, centre)).toBeNull();
    expect(researchedPointFor(wholeCountry, { lat: 39.5, lng: -8 })).toBeNull();
    expect(researchedPointFor(offTheTable, centre)).toEqual({ lat: 39.5, lng: -8 });
    expect(researchedPointFor(offTheTable, { lat: 144, lng: 7, basis: "producer" })).toBeNull();
    expect(researchedPointFor(offTheTable, null)).toBeNull();
  });
});

describe("placing wines directly", () => {
  it("placeWine answers undefined for a wine that is not on the list", () => {
    expect(placeWine(temp.db, 999, { lat: 1, lng: 1 })).toBeUndefined();
  });

  it("places every wine the table knows that has no point, and only those", () => {
    const known = createWine(temp.db, staRita);
    const byRegion = createWine(temp.db, { ...staRita, name: "Valley Floor", appellation: null });
    const unknown = createWine(temp.db, offTheTable);
    const already = createWine(temp.db, { ...staRita, name: "Old Vines", lat: 1, lng: 2 });

    expect(placeWinesFromTable(temp.db)).toBe(2);
    expect(point(known.id)).toEqual({ lat: 34.65, lng: -120.25 });
    expect(point(byRegion.id)).toEqual({ lat: 37, lng: -120 });
    expect(point(unknown.id)).toEqual({ lat: null, lng: null });
    expect(point(already.id)).toEqual({ lat: 1, lng: 2 });

    // Nothing left to do the second time.
    expect(placeWinesFromTable(temp.db)).toBe(0);
  });
});
