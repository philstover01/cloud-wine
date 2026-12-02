// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cellarInventory } from "@/lib/cellar/inventory";
import { addBottle, addPhoto, addResearch, createWine, listCellar, updateBottle } from "@/lib/db";
import { setOwnDates } from "@/lib/research/override";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const TODAY = new Date(2026, 11, 2);

/** A wine with bottles in the cellar and, optionally, a researched window. Original sample data. */
function stock(producer: string, bottles: number, window?: [number, number, number]) {
  const { db } = temp;
  const wine = createWine(db, { producer, name: "Reserve", vintage: 2019, colour: "red", country: "Portugal", region: "Douro" });
  const added = Array.from({ length: bottles }, () => addBottle(db, { wineId: wine.id }));
  if (window) {
    const [readyFrom, peak, drinkBy] = window;
    addResearch(db, { wineId: wine.id, readyFrom, peak, drinkBy, rung: 2, confidence: "medium", reason: "Sample." });
  }
  return { wine, bottles: added };
}

describe("cellarInventory", () => {
  it("is empty for an empty cellar", () => {
    expect(cellarInventory(temp.db, TODAY)).toEqual([]);
    expect(listCellar(temp.db)).toEqual([]);
  });

  it("lists each wine once with its bottles in the cellar, most urgent first", () => {
    stock("Hold House", 2, [2030, 2034, 2040]);
    stock("Past Place", 1, [2015, 2018, 2022]);
    stock("Ready Row", 3, [2022, 2030, 2036]);
    stock("Peak Point", 1, [2022, 2026, 2032]);
    stock("Drink Up Dell", 4, [2018, 2022, 2026]);
    stock("New Arrival", 1);

    const list = cellarInventory(temp.db, TODAY);
    expect(list.map((w) => [w.producer, w.status, w.bottles])).toEqual([
      ["Past Place", "past", 1],
      ["Drink Up Dell", "drink_up", 4],
      ["Peak Point", "peak", 1],
      ["Ready Row", "ready", 3],
      ["Hold House", "hold", 2],
      ["New Arrival", null, 1],
    ]);
    expect(list[0]).toMatchObject({ name: "Reserve", vintage: 2019, colour: "red", country: "Portugal", region: "Douro", confidence: "medium" });
    expect(list[5]).toMatchObject({ confidence: null, window: { readyFrom: null, peak: null, drinkBy: null } });
  });

  it("counts only bottles still in the cellar, and leaves out wines with none", () => {
    const { db } = temp;
    const some = stock("Some Left", 3, [2022, 2030, 2036]);
    const none = stock("All Gone", 1, [2022, 2030, 2036]);
    updateBottle(db, some.bottles[0].id, { status: "consumed", consumedAt: "2026-12-01T20:00:00.000Z" });
    updateBottle(db, none.bottles[0].id, { status: "consumed", consumedAt: "2026-12-01T20:00:00.000Z" });
    createWine(db, { producer: "Never Stocked", name: "Blanc" });

    expect(cellarInventory(db, TODAY).map((w) => [w.producer, w.bottles])).toEqual([["Some Left", 2]]);
  });

  it("goes by the newest research", () => {
    const { db } = temp;
    const clock = tickingClock();
    const { wine } = stock("Second Look", 1);
    addResearch(db, { wineId: wine.id, readyFrom: 2030, peak: 2034, drinkBy: 2040, rung: 4, confidence: "low", reason: "First." }, clock);
    addResearch(db, { wineId: wine.id, readyFrom: 2020, peak: 2026, drinkBy: 2031, rung: 1, confidence: "high", reason: "Second." }, clock);

    expect(cellarInventory(db, TODAY)[0]).toMatchObject({ status: "peak", confidence: "high", window: { drinkBy: 2031 } });
  });

  it("goes by a person's own dates over the researched ones, and says which are theirs", () => {
    const { db } = temp;
    const { wine } = stock("Own Dates", 1, [2018, 2022, 2036]);
    expect(setOwnDates(db, wine.id, { drinkBy: 2026 }).ok).toBe(true);

    expect(cellarInventory(db, TODAY)[0]).toMatchObject({
      status: "drink_up",
      window: { readyFrom: 2018, peak: 2022, drinkBy: 2026 },
      own: { readyFrom: false, peak: false, drinkBy: true },
    });

    // Cleared again: back to the research.
    setOwnDates(db, wine.id, { drinkBy: null });
    expect(cellarInventory(db, TODAY)[0]).toMatchObject({ status: "ready", own: { drinkBy: false } });
  });

  it("works out the status for the day asked about", () => {
    stock("Timeline", 1, [2022, 2030, 2036]);
    expect(cellarInventory(temp.db, new Date(2021, 5, 1))[0].status).toBe("hold");
    expect(cellarInventory(temp.db, new Date(2037, 0, 1))[0].status).toBe("past");
  });

  it("gives the address of the wine's newest label photo, or none", () => {
    const { db } = temp;
    const pictured = stock("Pictured", 2, [2022, 2030, 2036]);
    stock("Typed In", 1, [2022, 2030, 2036]);
    addPhoto(db, { bottleId: pictured.bottles[0].id, path: "photos/2026/11111111-1111-4111-8111-111111111111.jpg" });
    addPhoto(db, { bottleId: pictured.bottles[1].id, path: "photos/2026/22222222-2222-4222-8222-222222222222.jpg" });

    const list = cellarInventory(db, TODAY);
    expect(list.find((w) => w.producer === "Pictured")?.photo).toBe("/api/photos/2026/22222222-2222-4222-8222-222222222222.jpg");
    expect(list.find((w) => w.producer === "Typed In")?.photo).toBeNull();
  });
});
