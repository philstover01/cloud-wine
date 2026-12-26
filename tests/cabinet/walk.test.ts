import { describe, expect, it } from "vitest";
import { type LayoutSection, type Occupant, SECTION_EXAMPLES } from "@/lib/cabinet/layout";
import {
  type Walk,
  canGoBack,
  finishedRow,
  freePlaceIn,
  lastWine,
  markSaved,
  movedWords,
  newWalk,
  nextRow,
  otherSide,
  parseWalk,
  placeLook,
  stopLines,
  stopWords,
  unsavedBottles,
  walkBack,
  walkEnd,
  walkMove,
  walkProgress,
  walkRecord,
  walkStop,
} from "@/lib/cabinet/walk";

/** Original sample layout: a peg rack of 21 rows (19 of 2 sides by 3 deep, 2 of 3 deep) and a bin rack. */
const rack: LayoutSection = {
  id: 10,
  name: "Left rack",
  rows: SECTION_EXAMPLES[0].rows.map((shape, index) => ({ ...shape, id: 100 + index, number: index + 1 })),
};
const bins: LayoutSection = {
  id: 11,
  name: "Floor",
  rows: [
    { id: 300, number: 1, across: 1, depth: 1, bin: 2 },
    { id: 301, number: 2, across: 2, depth: 1, bin: null },
  ],
};

let n = 0;
const key = () => `place-${n++}`;

/** Records a run of actions and returns the walk. */
function walkThrough(section: LayoutSection, walk: Walk, kinds: ("photo" | "same" | "skip")[], occupants: Occupant[] = []): Walk {
  return kinds.reduce((current, kind) => walkRecord(section, current, occupants, kind, key()), walk);
}

const words = (section: LayoutSection, walk: Walk, occupants: Occupant[] = []) => {
  const stop = walkStop(section, walk, occupants);
  return stop ? stopWords(section, stop) : null;
};

describe("walking a rack", () => {
  it("names the first place in large-type words", () => {
    expect(words(rack, newWalk(10, 1))).toBe("Left rack · row 1 · left side · front");
    expect(words(rack, newWalk(10, 7))).toBe("Left rack · row 7 · left side · front");
  });

  it("goes front, second, third on one side, then the other side, then the next row down", () => {
    const seen: string[] = [];
    let walk = newWalk(10, 1);
    for (let i = 0; i < 7; i += 1) {
      seen.push(words(rack, walk)!);
      walk = walkRecord(rack, walk, [], "photo", key());
    }
    expect(seen).toEqual([
      "Left rack · row 1 · left side · front",
      "Left rack · row 1 · left side · second back",
      "Left rack · row 1 · left side · third back",
      "Left rack · row 1 · right side · front",
      "Left rack · row 1 · right side · second back",
      "Left rack · row 1 · right side · third back",
      "Left rack · row 2 · left side · front",
    ]);
  });

  it("names a short row's places without sides, and ends after the last row", () => {
    let walk = newWalk(10, 21);
    expect(words(rack, walk)).toBe("Left rack · row 21 · front");
    walk = walkThrough(rack, walk, ["photo", "photo"]);
    expect(words(rack, walk)).toBe("Left rack · row 21 · third back");
    walk = walkThrough(rack, walk, ["skip"]);
    expect(walkStop(rack, walk, [])).toBeNull();
    expect(walkProgress(rack, null).words).toBe("The end of the rack");
    expect(walkRecord(rack, walk, [], "photo", key())).toBe(walk);
  });

  it("passes over places that already hold a bottle", () => {
    const occupants: Occupant[] = [
      { rowId: 100, across: 1, depth: 1, bottleId: 1, wineId: 1 },
      { rowId: 100, across: 1, depth: 2, bottleId: 2, wineId: 1 },
    ];
    const walk = newWalk(10, 1);
    expect(words(rack, walk, occupants)).toBe("Left rack · row 1 · left side · third back");
  });

  it("shows where it is in the rack", () => {
    const walk = walkThrough(rack, newWalk(10, 7), ["photo", "photo", "photo", "photo", "photo", "photo"]);
    expect(walkProgress(rack, walkStop(rack, walk, []))).toEqual({ row: 8, of: 21, words: "Row 8 of 21" });
  });
});

describe("the one-tap buttons", () => {
  it("Skip this place moves on without a bottle", () => {
    const walk = walkThrough(rack, newWalk(10, 1), ["skip", "skip"]);
    expect(words(rack, walk)).toBe("Left rack · row 1 · left side · third back");
    expect(unsavedBottles(walk)).toHaveLength(0);
  });

  it("Same wine as the last one repeats the latest photo, past skipped places, with no new photo", () => {
    let walk = newWalk(10, 1);
    expect(walkRecord(rack, walk, [], "same", key())).toBe(walk);
    expect(lastWine(walk)).toBeNull();
    walk = walkThrough(rack, walk, ["photo", "same", "skip", "same"]);
    const [photo, same, , again] = walk.entries;
    expect(same).toMatchObject({ kind: "same", source: photo.key, position: { rowId: 100, across: 1, depth: 2 } });
    expect(again).toMatchObject({ kind: "same", source: photo.key, position: { rowId: 100, across: 2, depth: 1 } });
    expect(lastWine(walk)).toBe(photo.key);
    expect(unsavedBottles(walk)).toHaveLength(3);
  });

  it("Back one undoes the last place and the walk names it again", () => {
    let walk = walkThrough(rack, newWalk(10, 1), ["photo", "photo"]);
    expect(words(rack, walk)).toBe("Left rack · row 1 · left side · third back");
    walk = walkBack(walk);
    expect(words(rack, walk)).toBe("Left rack · row 1 · left side · second back");
    walk = walkBack(walkBack(walk));
    expect(walk.entries).toHaveLength(0);
    expect(canGoBack(walk)).toBe(false);
    expect(words(rack, walk)).toBe("Left rack · row 1 · left side · front");
  });

  it("Back one does not undo a place already saved", () => {
    const walk = markSaved(walkThrough(rack, newWalk(10, 1), ["photo"]));
    expect(canGoBack(walk)).toBe(false);
    expect(walkBack(walk)).toBe(walk);
  });
});

describe("a bin", () => {
  it("takes bottles while it has room, then moves on; a skip moves on at once", () => {
    let walk = newWalk(11, 1);
    expect(words(bins, walk)).toBe("Floor · row 1 · bin");
    walk = walkThrough(bins, walk, ["photo"]);
    expect(words(bins, walk)).toBe("Floor · row 1 · bin");
    walk = walkThrough(bins, walk, ["same"]);
    expect(words(bins, walk)).toBe("Floor · row 2 · left side");
    const emptied = walkThrough(bins, newWalk(11, 1), ["photo", "skip"]);
    expect(words(bins, emptied)).toBe("Floor · row 2 · left side");
  });
});

describe("the confirm pass", () => {
  it("is offered once the walk moves past a row with bottles to check, or reaches the end", () => {
    let walk = walkThrough(rack, newWalk(10, 19), ["photo", "same", "photo", "skip", "photo"]);
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))).toBeNull();
    walk = walkThrough(rack, walk, ["photo"]);
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))?.number).toBe(19);
    walk = markSaved(walk);
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))).toBeNull();
    walk = walkThrough(rack, walk, ["skip", "skip", "skip", "photo", "photo", "photo"]);
    expect(walkStop(rack, walk, [])).toBeNull();
    expect(finishedRow(rack, walk, null)?.number).toBe(21);
  });

  it("is not offered for a row of skipped places", () => {
    const walk = walkThrough(rack, newWalk(10, 21), ["skip", "skip", "skip"]);
    expect(finishedRow(rack, walk, null)).toBeNull();
  });

  it("goes on from where it was after a save", () => {
    const walk = markSaved(walkThrough(rack, newWalk(10, 1), ["photo", "photo"]));
    // The saved bottles are now in the cabinet; the walk carries on behind them.
    const occupants: Occupant[] = walk.entries.map((entry, index) => ({ ...entry.position, bottleId: index + 1, wineId: 1 }));
    expect(words(rack, walk, occupants)).toBe("Left rack · row 1 · left side · third back");
  });
});

describe("pausing and resuming", () => {
  it("a kept walk reads back as it was, at the same place", () => {
    const walk = walkThrough(rack, newWalk(10, 7), ["photo", "same", "skip"]);
    const back = parseWalk(JSON.parse(JSON.stringify(walk)));
    expect(back).toEqual(walk);
    expect(words(rack, back!)).toBe(words(rack, walk));
  });

  it("anything else is not a walk", () => {
    expect(parseWalk(null)).toBeNull();
    expect(parseWalk({ sectionId: 1, startRow: 0, entries: [] })).toBeNull();
    expect(parseWalk({ sectionId: 1, startRow: 1, entries: [{ key: "a", kind: "drunk", position: { rowId: 1 } }] })).toBeNull();
  });
});

describe("moving without recording", () => {
  const at = (rowId: number, across: number, depth: number) => ({ rowId, across, depth });

  it("goes to any free place, onward or back, and never to a taken one", () => {
    const walk = newWalk(10, 1);
    const there = walkMove(rack, walk, [], at(104, 2, 3), key());
    expect(walkStop(rack, there, [])).toEqual(at(104, 2, 3));
    expect(unsavedBottles(there)).toHaveLength(0);
    expect(walkStop(rack, walkMove(rack, there, [], at(100, 1, 2), key()), [])).toEqual(at(100, 1, 2));
    const occupants: Occupant[] = [{ ...at(104, 2, 3), bottleId: 1, wineId: 1 }];
    expect(walkMove(rack, walk, occupants, at(104, 2, 3), key())).toBe(walk);
    expect(walkMove(rack, walk, [], at(100, 1, 1), key())).toBe(walk);
  });

  it("finds the other side and the next row with room", () => {
    const walk = newWalk(10, 1);
    const full: Occupant[] = [1, 2, 3].map((depth) => ({ ...at(100, 2, depth), bottleId: depth, wineId: 1 }));
    expect(otherSide(rack, walk, [])).toEqual(at(100, 2, 1));
    expect(otherSide(rack, walk, full)).toBeNull();
    expect(otherSide(rack, newWalk(10, 20), [])).toBeNull();
    expect(nextRow(rack, walk, [])).toEqual(at(101, 1, 1));
    expect(nextRow(rack, newWalk(10, 21), [])).toBeNull();
    expect(walkStop(rack, walkEnd(rack, walk, [], key()), [])).toBeNull();
    expect(freePlaceIn(bins.rows[0], null, [])).toEqual({ rowId: 300, across: null, depth: null });
  });

  it("offers the check of a row left early, and not again for the moves after it", () => {
    let walk = walkRecord(rack, newWalk(10, 1), [], "photo", key());
    walk = walkMove(rack, walk, [], nextRow(rack, walk, [])!, key());
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))?.number).toBe(1);
    walk = markSaved(walk);
    walk = walkMove(rack, walk, [], at(110, 1, 1), key());
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))).toBeNull();
  });

  it("starts at a chosen place", () => {
    expect(walkStop(rack, newWalk(10, 3, at(102, 2, 2)), [])).toEqual(at(102, 2, 2));
  });

  it("tells a place passed by from one not reached", () => {
    const walk = walkThrough(rack, newWalk(10, 1), ["photo", "skip"]);
    const looks = [at(100, 1, 1), at(100, 1, 2), at(100, 1, 3), at(100, 2, 1)].map((one) => placeLook(rack, walk, [], one));
    expect(looks).toEqual(["filled", "skipped", "current", "open"]);
  });

  it("says a place on two lines, and a move in one", () => {
    expect(stopLines(rack, at(100, 1, 2))).toEqual({ row: "Left rack · row 1", place: ["Left side", "second back"] });
    expect(stopLines(bins, { rowId: 300, across: null, depth: null })).toEqual({ row: "Floor · row 1", place: ["Bin"] });
    expect(movedWords(rack, at(100, 1, 1), at(100, 1, 2))).toBe("Moved to left side, second back");
    expect(movedWords(rack, at(100, 2, 3), at(101, 1, 1))).toBe("Moved to row 2, left side, front");
    expect(movedWords(rack, at(100, 1, 1), at(100, 1, 1))).toBeNull();
  });

  it("reads back a walk kept before places could be skipped", () => {
    const old = { sectionId: 10, startRow: 1, entries: [{ key: "place-0", kind: "empty", position: at(100, 1, 1), source: null, saved: false }] };
    const walk = parseWalk(old)!;
    expect(walk.entries[0].kind).toBe("skip");
    expect(walkStop(rack, walk, [])).toEqual(at(100, 1, 2));
  });
});
