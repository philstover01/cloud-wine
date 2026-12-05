import { describe, expect, it } from "vitest";
import { type LayoutRow, type Occupant, type LayoutSection, SECTION_EXAMPLES, runOfPlaces, runStopWords } from "@/lib/cabinet/layout";
import { newWalk, walkRecord, walkRecordCount, walkStop } from "@/lib/cabinet/walk";
import { addedWords } from "@/lib/cellar/added";

// A peg row of 2 sides by 3 deep (6 bottles), a short row of 3 deep, and a bin of 4.
const peg: LayoutRow = { id: 1, number: 7, across: 2, depth: 3, bin: null };
const short: LayoutRow = { id: 2, number: 20, across: 1, depth: 3, bin: null };
const bin: LayoutRow = { id: 3, number: 1, across: 1, depth: 1, bin: 4 };
const at = (rowId: number, across: number | null, depth: number | null, bottleId = 99): Occupant => ({ rowId, across, depth, bottleId, wineId: 9 });
const slots = (run: { places: { across: number | null; depth: number | null }[] }) => run.places.map((p) => `${p.across}/${p.depth}`);

describe("consecutive places for several bottles", () => {
  it("goes front, second, third, then on to the other side", () => {
    const run = runOfPlaces(peg, { across: 1, depth: 1 }, 4, []);
    expect(slots(run)).toEqual(["1/1", "1/2", "1/3", "2/1"]);
    expect(run.stopped).toBeNull();
  });

  it("starts from the place chosen, partway along a side", () => {
    expect(slots(runOfPlaces(peg, { across: 1, depth: 3 }, 2, []))).toEqual(["1/3", "2/1"]);
  });

  it("stops at the end of a full row, leaving the rest to place by hand", () => {
    const run = runOfPlaces(peg, { across: 1, depth: 1 }, 8, []);
    expect(run.places).toHaveLength(6);
    expect(run.stopped).toBe("row-end");
    const shortRun = runOfPlaces(short, { across: 1, depth: 2 }, 3, []);
    expect(slots(shortRun)).toEqual(["1/2", "1/3"]);
    expect(shortRun.stopped).toBe("row-end");
  });

  it("stops at a place that holds another bottle", () => {
    const run = runOfPlaces(peg, { across: 1, depth: 1 }, 3, [at(1, 1, 3)]);
    expect(slots(run)).toEqual(["1/1", "1/2"]);
    expect(run.stopped).toBe("taken");
    expect(runOfPlaces(peg, { across: 1, depth: 3 }, 1, [at(1, 1, 3)])).toEqual({ places: [], stopped: "taken" });
  });

  it("does not count the bottles being placed as in the way", () => {
    expect(runOfPlaces(peg, { across: 1, depth: 1 }, 2, [at(1, 1, 2, 5)], [5]).stopped).toBeNull();
  });

  it("fills a bin as far as it has room", () => {
    const run = runOfPlaces(bin, { across: null, depth: null }, 3, [at(3, null, null), at(3, null, null, 98)]);
    expect(run.places).toHaveLength(2);
    expect(run.stopped).toBe("full");
  });

  it("says plainly why a run stopped and what is left", () => {
    expect(runStopWords(2, 1, "row-end", 7)).toBe("2 placed: row 7 has no more places from there, so place the last one by hand.");
    expect(runStopWords(1, 2, "taken", 7)).toBe("1 placed: the next place in row 7 holds another bottle, so place the other 2 by hand.");
    expect(runStopWords(0, 3, "full", 1)).toBe("None placed: the bin in row 1 is full, so place the other 3 by hand.");
  });
});

describe("the words after adding", () => {
  it("says how many were added, and the new total when the wine was on the list", () => {
    expect(addedWords({ added: 3, matched: false, bottlesInCellar: 3 })).toBe("3 bottles added. A new wine for the list.");
    expect(addedWords({ added: 1, matched: false, bottlesInCellar: 1 })).toBe("1 bottle added. A new wine for the list.");
    expect(addedWords({ added: 3, matched: true, bottlesInCellar: 5 })).toBe("3 bottles added, now 5 in the cellar.");
  });
});

describe("a count in Walk the rack", () => {
  const rack: LayoutSection = {
    id: 10,
    name: "Left rack",
    rows: SECTION_EXAMPLES[0].rows.map((shape, index) => ({ ...shape, id: 100 + index, number: index + 1 })),
  };
  let n = 0;
  const key = () => `k-${n++}`;

  it("moves the walk on that many places: the photo, then the same wine", () => {
    const { walk, recorded, rowEnded } = walkRecordCount(rack, newWalk(10, 1), [], "photo", 3, key);
    expect(recorded).toBe(3);
    expect(rowEnded).toBe(false);
    expect(walk.entries.map((e) => e.kind)).toEqual(["photo", "same", "same"]);
    expect(walk.entries.slice(1).every((e) => e.source === walk.entries[0].key)).toBe(true);
    expect(walk.entries.map((e) => `${e.position.across}/${e.position.depth}`)).toEqual(["1/1", "1/2", "1/3"]);
    expect(walkStop(rack, walk, [])).toEqual({ rowId: 100, across: 2, depth: 1 });
  });

  it("repeats the last wine for a count of Same wine", () => {
    const first = walkRecord(rack, newWalk(10, 1), [], "photo", key());
    const { walk } = walkRecordCount(rack, first, [], "same", 2, key);
    expect(walk.entries.map((e) => e.source)).toEqual([null, first.entries[0].key, first.entries[0].key]);
  });

  it("stops at the end of the row", () => {
    const four = walkRecordCount(rack, newWalk(10, 1), [], "photo", 4, key).walk;
    const { walk, recorded, rowEnded } = walkRecordCount(rack, four, [], "same", 5, key);
    expect(recorded).toBe(2);
    expect(rowEnded).toBe(true);
    expect(walk.entries.every((e) => e.position.rowId === 100)).toBe(true);
    expect(walkStop(rack, walk, [])?.rowId).toBe(101);
  });
});
