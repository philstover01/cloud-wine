// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  type LayoutSection,
  type Occupant,
  SECTION_EXAMPLES,
  buildRows,
  describeRows,
  inFrontOf,
  mostUrgent,
  nextFreePlace,
  placeAddress,
  placeIsFree,
  reachOrder,
  reachRank,
  rowCapacity,
  rowSlots,
  sectionCapacity,
  shapeWords,
  slotFits,
  suggestedSlot,
} from "@/lib/cabinet/layout";
import { parsePosition, parseSection } from "@/lib/cabinet/setup";

const SIX = { across: 2, depth: 3, bin: null };
const THREE = { across: 1, depth: 3, bin: null };

// A peg rack shaped like the one in the ticket: 21 rows, 19 of 6 and the bottom 2 of 3.
const rack: LayoutSection = {
  id: 1,
  name: "Middle rack",
  rows: buildRows(21, SIX, new Map([[20, THREE], [21, THREE]])).map((shape, index) => ({ ...shape, id: 100 + index, number: index + 1 })),
};
const row = (number: number) => rack.rows[number - 1];
const at = (bottleId: number, wineId: number, number: number, across: number | null, depth: number | null): Occupant => ({
  bottleId,
  wineId,
  rowId: row(number).id,
  across,
  depth,
});

describe("the shape of a rack", () => {
  it("holds 19 rows of 6 and 2 of 3: 120 bottles", () => {
    expect(rack.rows).toHaveLength(21);
    expect(sectionCapacity(rack)).toBe(120);
    expect(rowCapacity(row(7))).toBe(6);
    expect(rowCapacity(row(21))).toBe(3);
    expect(rowCapacity({ across: 1, depth: 1, bin: 12 })).toBe(12);
  });

  it("finds the usual row and the rows that differ, as the setup screen shows them", () => {
    const { usual, different } = describeRows(rack.rows);
    expect(usual).toEqual(SIX);
    expect([...different.keys()]).toEqual([20, 21]);
    expect(different.get(20)).toEqual(THREE);
    expect(buildRows(21, usual, different)).toEqual(rack.rows.map(({ across, depth, bin }) => ({ across, depth, bin })));
  });

  it("starts from the peg-rack example in one tap", () => {
    expect(sectionCapacity(SECTION_EXAMPLES[0])).toBe(120);
    expect(SECTION_EXAMPLES[0].rows).toHaveLength(21);
  });

  it("says what a row holds in words", () => {
    expect(shapeWords(SIX)).toBe("6 bottles (2 sides, 3 deep)");
    expect(shapeWords({ across: 8, depth: 1, bin: null })).toBe("8 bottles (8 across)");
    expect(shapeWords({ across: 1, depth: 1, bin: null })).toBe("1 bottle");
    expect(shapeWords({ across: 1, depth: 1, bin: 12 })).toBe("Bin of 12");
  });
});

describe("places in words", () => {
  it("reads as a person says it", () => {
    expect(placeAddress({ section: "Middle rack", row: row(7) }, { across: 1, depth: 2 })).toBe("Middle rack, row 7, left side, second back");
    expect(placeAddress({ section: "Middle rack", row: row(7) }, { across: 2, depth: 1 })).toBe("Middle rack, row 7, right side, front");
    expect(placeAddress({ section: "Middle rack", row: row(21) }, { across: 1, depth: 3 })).toBe("Middle rack, row 21, third back");
  });

  it("leaves out the side and the depth when a simple grid has neither", () => {
    expect(placeAddress({ section: "Shelf", row: { across: 1, depth: 1, bin: null, number: 3 } }, { across: 1, depth: 1 })).toBe("Shelf, row 3");
    expect(placeAddress({ section: "Shelf", row: { across: 8, depth: 1, bin: null, number: 3 } }, { across: 5, depth: 1 })).toBe("Shelf, row 3, slot 5");
    expect(placeAddress({ section: "Shelf", row: { across: 3, depth: 1, bin: null, number: 1 } }, { across: 2, depth: 1 })).toBe("Shelf, row 1, middle");
  });

  it("names a bin, and the cabinet when there is more than one", () => {
    expect(placeAddress({ section: "Floor", row: { across: 1, depth: 1, bin: 12, number: 1 } }, { across: null, depth: null })).toBe("Floor, row 1, bin");
    expect(placeAddress({ cabinet: "Garage", section: "Left rack", row: row(1) }, { across: 1, depth: 1 })).toBe("Garage · Left rack, row 1, left side, front");
  });
});

describe("loading order", () => {
  it("goes front, second, third on one side, then the other side", () => {
    expect(rowSlots(SIX)).toEqual([
      { across: 1, depth: 1 },
      { across: 1, depth: 2 },
      { across: 1, depth: 3 },
      { across: 2, depth: 1 },
      { across: 2, depth: 2 },
      { across: 2, depth: 3 },
    ]);
    expect(rowSlots({ across: 1, depth: 1, bin: 6 })).toEqual([]);
  });

  it("offers the same shelf, next slot, moving down a row when one is full", () => {
    expect(nextFreePlace(rack, { rowId: row(1).id, across: 1, depth: 1 }, [])).toEqual({ rowId: row(1).id, across: 1, depth: 2 });
    expect(nextFreePlace(rack, { rowId: row(1).id, across: 2, depth: 3 }, [])).toEqual({ rowId: row(2).id, across: 1, depth: 1 });
    // Taken slots are stepped over.
    const taken = [at(1, 9, 2, 1, 1), at(2, 9, 2, 1, 2)];
    expect(nextFreePlace(rack, { rowId: row(1).id, across: 2, depth: 3 }, taken)).toEqual({ rowId: row(2).id, across: 1, depth: 3 });
    // Nothing after the last slot of the rack.
    expect(nextFreePlace(rack, { rowId: row(21).id, across: 1, depth: 3 }, [])).toBeNull();
  });
});

describe("one bottle to a slot", () => {
  it("refuses a taken slot and a slot the row does not have", () => {
    const taken = [at(1, 9, 7, 1, 1)];
    expect(placeIsFree(row(7), { across: 1, depth: 1 }, taken)).toBe(false);
    expect(placeIsFree(row(7), { across: 1, depth: 1 }, taken, 1)).toBe(true); // its own slot
    expect(placeIsFree(row(7), { across: 1, depth: 2 }, taken)).toBe(true);
    expect(placeIsFree(row(21), { across: 2, depth: 1 }, [])).toBe(false);
    expect(slotFits(row(7), { across: 3, depth: 1 })).toBe(false);
    expect(slotFits(row(7), { across: null, depth: null })).toBe(false);
  });

  it("lets a bin hold several, up to its size", () => {
    const bin = { id: 500, number: 1, across: 1, depth: 1, bin: 2 };
    const inBin = (bottleId: number): Occupant => ({ bottleId, wineId: 1, rowId: 500, across: null, depth: null });
    expect(placeIsFree(bin, { across: null, depth: null }, [inBin(1)])).toBe(true);
    expect(placeIsFree(bin, { across: null, depth: null }, [inBin(1), inBin(2)])).toBe(false);
    expect(placeIsFree(bin, { across: 1, depth: 1 }, [])).toBe(false);
  });
});

describe("behind the others", () => {
  it("suggests the slot behind the same wine when the row already holds it", () => {
    const here = [at(1, 5, 7, 2, 1), at(2, 5, 7, 2, 2), at(3, 8, 7, 1, 1)];
    expect(suggestedSlot(row(7), here, 5)).toEqual({ slot: { across: 2, depth: 3 }, behind: true });
  });

  it("falls back to the first free slot when the wine is not in the row, or its side is full", () => {
    const here = [at(1, 8, 7, 1, 1)];
    expect(suggestedSlot(row(7), here, 5)).toEqual({ slot: { across: 1, depth: 2 }, behind: false });
    const fullSide = [at(1, 5, 7, 1, 1), at(2, 5, 7, 1, 2), at(3, 5, 7, 1, 3)];
    expect(suggestedSlot(row(7), fullSide, 5)).toEqual({ slot: { across: 2, depth: 1 }, behind: false });
  });

  it("has nothing to suggest in a full row", () => {
    const full = rowSlots(row(21)).map((slot, index) => at(index + 1, 9, 21, slot.across, slot.depth));
    expect(suggestedSlot(row(21), full, 9)).toBeNull();
  });
});

describe("finding a bottle", () => {
  it("lists what is in front of a bottle on the same side, front first", () => {
    const here = [at(3, 7, 7, 1, 3), at(1, 5, 7, 1, 1), at(2, 6, 7, 1, 2), at(4, 8, 7, 2, 1)];
    expect(inFrontOf(here[0], here).map((one) => one.bottleId)).toEqual([1, 2]);
    expect(inFrontOf(here[1], here)).toEqual([]);
    expect(inFrontOf({ rowId: 500, across: null, depth: null }, here)).toEqual([]);
  });

  it("reaches for front bottles first", () => {
    expect(reachOrder([{ bottleId: 1, depth: 3 }, { bottleId: 2, depth: 1 }, { bottleId: 3, depth: null }]).map((one) => one.bottleId)).toEqual([2, 3, 1]);
  });

  it("opens the front bottle first, then one with no place, then ones further back", () => {
    expect(reachRank({ depth: 1 })).toBeLessThan(reachRank(undefined));
    expect(reachRank({ depth: null })).toBe(reachRank({ depth: 1 }));
    expect(reachRank(undefined)).toBeLessThan(reachRank({ depth: 2 }));
  });

  it("tints a row by the most urgent status in it", () => {
    expect(mostUrgent(["hold", "ready", "drink_up", null])).toBe("drink_up");
    expect(mostUrgent(["hold", "past"])).toBe("past");
    expect(mostUrgent([null])).toBeNull();
    expect(mostUrgent([])).toBeNull();
  });
});

describe("checking what is sent", () => {
  it("takes a rack with a name and rows", () => {
    expect(parseSection({ name: "  Left   rack ", rows: [{ across: 2, depth: 3 }, { bin: 12 }] })).toEqual({
      ok: true,
      section: { name: "Left rack", rows: [SIX, { across: 1, depth: 1, bin: 12 }] },
    });
  });

  it("refuses a rack with no name, no rows, or a row it cannot hold", () => {
    expect(parseSection({ name: "", rows: [] })).toEqual({ ok: false, errors: { name: expect.any(String), rows: expect.any(String) } });
    expect(parseSection({ name: "Rack", rows: [{ across: 13, depth: 1 }] }).ok).toBe(false);
    expect(parseSection({ name: "Rack", rows: [{ across: 1, depth: 0 }] }).ok).toBe(false);
    expect(parseSection({ name: "Rack", rows: Array.from({ length: 61 }, () => SIX) }).ok).toBe(false);
  });

  it("takes a place as a row and a slot, or a row's bin", () => {
    expect(parsePosition({ rowId: 4, across: 1, depth: 2 })).toEqual({ rowId: 4, slot: { across: 1, depth: 2 } });
    expect(parsePosition({ rowId: 4 })).toEqual({ rowId: 4, slot: { across: null, depth: null } });
    expect(parsePosition({ rowId: 4, across: 1 })).toBeNull();
    expect(parsePosition({ rowId: 0, across: 1, depth: 1 })).toBeNull();
  });
});
