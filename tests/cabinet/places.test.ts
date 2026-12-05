// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStubProvider } from "@/lib/ai/stub";
import type { AiProvider } from "@/lib/ai/types";
import { SECTION_EXAMPLES, buildRows } from "@/lib/cabinet/layout";
import {
  addCabinet,
  addSection,
  assignPlace,
  cabinetLayout,
  cabinetPicture,
  changeSection,
  findWine,
  freePlace,
  placesByWine,
  removeCabinet,
  removeSection,
} from "@/lib/cabinet/places";
import { consumeBottle, putBackBottle } from "@/lib/cellar/consume";
import { cellarInventory } from "@/lib/cellar/inventory";
import { addBottle, addResearch, createWine, deleteBottle, getBottlePlace, listBottlePlaces, setBottlePlace, updateBottle } from "@/lib/db";
import { saveEvent } from "@/lib/events/events";
import { suggestBottles } from "@/lib/sommelier/suggest";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const TODAY = new Date(2026, 11, 4);
const SIX = { across: 2, depth: 3, bin: null };

/** A cabinet with a peg rack of 21 rows (19 of 6, 2 of 3) and a floor bin of 2. */
function setUp() {
  const { db } = temp;
  const cabinet = addCabinet(db, "Wine cabinet");
  const rack = addSection(db, cabinet.id, "Middle rack", SECTION_EXAMPLES[0].rows);
  const floor = addSection(db, cabinet.id, "Floor", [{ across: 1, depth: 1, bin: 2 }]);
  if (!rack.ok || !floor.ok) throw new Error("setup failed");
  const [middle, bins] = cabinetLayout(db)[0].sections;
  return { cabinet, middle, bins, row: (n: number) => middle.rows[n - 1].id, bin: bins.rows[0].id };
}

/** An original sample wine with bottles in the cellar and a window. */
function stock(producer: string, bottles: number, window: [number, number, number] = [2022, 2026, 2032]) {
  const { db } = temp;
  const wine = createWine(db, { producer, name: "Reserve", vintage: 2019, colour: "red" });
  const added = Array.from({ length: bottles }, () => addBottle(db, { wineId: wine.id }));
  const [readyFrom, peak, drinkBy] = window;
  addResearch(db, { wineId: wine.id, readyFrom, peak, drinkBy, rung: 2, confidence: "medium", reason: "Sample." });
  return { wine, bottles: added.map((bottle) => bottle.id) };
}

describe("the layout", () => {
  it("keeps cabinets, racks left to right, and rows from the top", () => {
    const { middle, bins } = setUp();
    const [cabinet] = cabinetLayout(temp.db);
    expect(cabinet.name).toBe("Wine cabinet");
    expect(cabinet.sections.map((section) => section.name)).toEqual(["Middle rack", "Floor"]);
    expect(middle.rows.map((row) => row.number)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
    expect(middle.rows[19]).toMatchObject({ across: 1, depth: 3, bin: null });
    expect(bins.rows[0]).toMatchObject({ bin: 2 });
  });

  it("changes a rack's rows, keeping the bottles in rows that stay", () => {
    const { middle, row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 1);
    expect(assignPlace(temp.db, bottles[0], row(2), { across: 1, depth: 1 }).ok).toBe(true);
    expect(changeSection(temp.db, middle.id, "Middle", buildRows(5, SIX))).toEqual({ ok: true, sectionId: middle.id });
    const after = cabinetLayout(temp.db)[0].sections[0];
    expect(after.name).toBe("Middle");
    expect(after.rows).toHaveLength(5);
    expect(after.rows[1].id).toBe(row(2));
    expect(getBottlePlace(temp.db, bottles[0])?.rowId).toBe(row(2));
  });

  it("refuses a change that would take away a place a bottle sits in", () => {
    const { middle, row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 2);
    assignPlace(temp.db, bottles[0], row(10), { across: 2, depth: 3 });
    assignPlace(temp.db, bottles[1], row(1), { across: 2, depth: 1 });
    // Fewer rows, and the first row made one deep on one side: both bottles would lose their place.
    const rows = buildRows(5, SIX, new Map([[1, { across: 1, depth: 1, bin: null }]]));
    expect(changeSection(temp.db, middle.id, "Middle rack", rows)).toEqual({ ok: false, reason: "in-use", bottles: 2 });
    expect(cabinetLayout(temp.db)[0].sections[0].rows).toHaveLength(21);
  });

  it("removes a rack with bottles in it only when asked twice; the bottles stay in the cellar", () => {
    const { middle, row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 1);
    assignPlace(temp.db, bottles[0], row(1), { across: 1, depth: 1 });
    expect(removeSection(temp.db, middle.id)).toEqual({ ok: false, reason: "in-use", bottles: 1 });
    expect(removeSection(temp.db, middle.id, true)).toEqual({ ok: true, unplaced: 1 });
    expect(getBottlePlace(temp.db, bottles[0])).toBeUndefined();
    expect(cellarInventory(temp.db, TODAY)[0].bottles).toBe(1);
  });

  it("removes an empty cabinet straight away", () => {
    const { cabinet } = setUp();
    expect(removeCabinet(temp.db, cabinet.id)).toEqual({ ok: true, unplaced: 0 });
    expect(cabinetLayout(temp.db)).toEqual([]);
  });
});

describe("putting bottles in places", () => {
  it("assigns a place and says it in words", () => {
    const { row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 1);
    expect(assignPlace(temp.db, bottles[0], row(7), { across: 1, depth: 2 })).toEqual({
      ok: true,
      address: "Middle rack, row 7, left side, second back",
    });
  });

  it("moves a bottle, freeing the slot it was in", () => {
    const { row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 2);
    assignPlace(temp.db, bottles[0], row(7), { across: 1, depth: 1 });
    expect(assignPlace(temp.db, bottles[0], row(8), { across: 2, depth: 1 }).ok).toBe(true);
    expect(listBottlePlaces(temp.db)).toHaveLength(1);
    expect(assignPlace(temp.db, bottles[1], row(7), { across: 1, depth: 1 }).ok).toBe(true);
  });

  it("never puts two bottles in one slot", () => {
    const { row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 2);
    assignPlace(temp.db, bottles[0], row(7), { across: 1, depth: 1 });
    expect(assignPlace(temp.db, bottles[1], row(7), { across: 1, depth: 1 })).toEqual({ ok: false, reason: "taken" });
    // The database refuses it too, whoever writes.
    expect(() => setBottlePlace(temp.db, bottles[1], { rowId: row(7), across: 1, depth: 1 })).toThrow();
    expect(listBottlePlaces(temp.db)).toHaveLength(1);
  });

  it("lets a bin hold several bottles, up to its size", () => {
    const { bin } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 3);
    expect(assignPlace(temp.db, bottles[0], bin, { across: null, depth: null }).ok).toBe(true);
    expect(assignPlace(temp.db, bottles[1], bin, { across: null, depth: null })).toEqual({ ok: true, address: "Floor, row 1, bin" });
    expect(assignPlace(temp.db, bottles[2], bin, { across: null, depth: null })).toEqual({ ok: false, reason: "full" });
  });

  it("refuses a place the rack does not have, an opened bottle and a bottle not on the list", () => {
    const { row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 2);
    expect(assignPlace(temp.db, bottles[0], row(21), { across: 2, depth: 1 })).toEqual({ ok: false, reason: "no-such-place" });
    expect(assignPlace(temp.db, bottles[0], 9999, { across: 1, depth: 1 })).toEqual({ ok: false, reason: "no-such-place" });
    expect(assignPlace(temp.db, bottles[0], row(1), { across: null, depth: null })).toEqual({ ok: false, reason: "no-such-place" });
    updateBottle(temp.db, bottles[1], { status: "consumed", consumedAt: "2026-12-01T12:00:00.000Z" });
    expect(assignPlace(temp.db, bottles[1], row(1), { across: 1, depth: 1 })).toEqual({ ok: false, reason: "not-in-cellar" });
    expect(assignPlace(temp.db, 9999, row(1), { across: 1, depth: 1 })).toEqual({ ok: false, reason: "not-found" });
  });

  it("takes a bottle out of its place, keeping it in the cellar", () => {
    const { row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 1);
    assignPlace(temp.db, bottles[0], row(1), { across: 1, depth: 1 });
    expect(freePlace(temp.db, bottles[0])).toBe(true);
    expect(freePlace(temp.db, bottles[0])).toBe(false);
    expect(cellarInventory(temp.db, TODAY)[0].bottles).toBe(1);
  });
});

describe("opening a bottle frees its slot", () => {
  it("when it is marked as opened, from the front first", () => {
    const { row } = setUp();
    const { wine, bottles } = stock("Quinta da Serra Alta", 2);
    // The oldest bottle sits behind the newer one.
    assignPlace(temp.db, bottles[0], row(3), { across: 1, depth: 2 });
    assignPlace(temp.db, bottles[1], row(3), { across: 1, depth: 1 });
    const opened = consumeBottle(temp.db, wine.id);
    expect(opened.ok && opened.bottle.id).toBe(bottles[1]);
    expect(getBottlePlace(temp.db, bottles[1])).toBeUndefined();
    expect(getBottlePlace(temp.db, bottles[0])).toMatchObject({ depth: 2 });
    // Another bottle can go in the freed slot.
    const other = stock("Bodega Monte Claro", 1);
    expect(assignPlace(temp.db, other.bottles[0], row(3), { across: 1, depth: 1 }).ok).toBe(true);
  });

  it("when it is opened at an event, and does not come back on undo", () => {
    const { row } = setUp();
    const { wine, bottles } = stock("Quinta da Serra Alta", 1);
    assignPlace(temp.db, bottles[0], row(1), { across: 1, depth: 1 });
    saveEvent(temp.db, { name: "Dinner", date: "2026-12-03", note: null, bottleIds: [], open: [{ wineId: wine.id, bottles: 1 }] });
    expect(listBottlePlaces(temp.db)).toEqual([]);
    putBackBottle(temp.db, bottles[0]);
    expect(getBottlePlace(temp.db, bottles[0])).toBeUndefined();
  });

  it("when a bottle is taken off the list", () => {
    const { row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 1);
    assignPlace(temp.db, bottles[0], row(1), { across: 1, depth: 1 });
    deleteBottle(temp.db, bottles[0]);
    expect(listBottlePlaces(temp.db)).toEqual([]);
  });
});

describe("find this bottle", () => {
  it("says where each bottle is and which wines are in front of it", () => {
    const { row } = setUp();
    const hidden = stock("Quinta da Serra Alta", 2);
    const front = stock("Bodega Monte Claro", 1, [2020, 2023, 2026]);
    const middle = stock("Clos des Grives", 1, [2030, 2034, 2040]);
    assignPlace(temp.db, front.bottles[0], row(7), { across: 1, depth: 1 });
    assignPlace(temp.db, middle.bottles[0], row(7), { across: 1, depth: 2 });
    assignPlace(temp.db, hidden.bottles[0], row(7), { across: 1, depth: 3 });

    expect(findWine(temp.db, hidden.wine.id, TODAY)).toEqual({
      wineId: hidden.wine.id,
      wine: "Quinta da Serra Alta Reserve 2019",
      placed: [
        {
          bottleId: hidden.bottles[0],
          rowId: row(7),
          address: "Middle rack, row 7, left side, third back",
          inFront: ["Bodega Monte Claro Reserve 2019", "Clos des Grives Reserve 2019"],
        },
      ],
      unplaced: 1,
    });
    expect(findWine(temp.db, front.wine.id, TODAY)?.placed[0].inFront).toEqual([]);
    expect(findWine(temp.db, 9999, TODAY)).toBeUndefined();
  });

  it("gives every placed bottle its wine and status for the cabinet view", () => {
    const { row } = setUp();
    const past = stock("Bodega Monte Claro", 1, [2015, 2018, 2021]);
    assignPlace(temp.db, past.bottles[0], row(1), { across: 2, depth: 1 });
    expect(cabinetPicture(temp.db, TODAY).placed).toEqual([
      {
        bottleId: past.bottles[0],
        wineId: past.wine.id,
        rowId: row(1),
        across: 2,
        depth: 1,
        wine: "Bodega Monte Claro Reserve 2019",
        status: "past",
        address: "Middle rack, row 1, right side, front",
      },
    ]);
  });
});

describe("the place beside each bottle", () => {
  it("shows on the cellar list, the one to reach for first first", () => {
    const { row } = setUp();
    const { wine, bottles } = stock("Quinta da Serra Alta", 3);
    assignPlace(temp.db, bottles[0], row(4), { across: 2, depth: 2 });
    assignPlace(temp.db, bottles[1], row(4), { across: 2, depth: 1 });
    expect(placesByWine(temp.db).get(wine.id)).toEqual(["Middle rack, row 4, right side, front", "Middle rack, row 4, right side, second back"]);
    expect(cellarInventory(temp.db, TODAY)[0].places).toEqual([
      "Middle rack, row 4, right side, front",
      "Middle rack, row 4, right side, second back",
    ]);
  });

  it("comes with each suggestion from What should we open?", async () => {
    const { row } = setUp();
    const { bottles } = stock("Quinta da Serra Alta", 2);
    assignPlace(temp.db, bottles[1], row(2), { across: 1, depth: 1 });
    const provider: AiProvider = {
      ...createStubProvider(),
      async recommend(cellar) {
        return { picks: cellar.map((bottle) => ({ bottleId: bottle.bottleId, reason: "Sample." })) };
      },
    };
    const [pick] = await suggestBottles(temp.db, provider, { description: "Dinner" }, TODAY);
    // The bottle at the front is the one offered, with its place.
    expect(pick.bottleId).toBe(bottles[1]);
    expect(pick.place).toBe("Middle rack, row 2, left side, front");
  });
});
