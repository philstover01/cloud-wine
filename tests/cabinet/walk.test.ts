import { describe, expect, it } from "vitest";
import { type LayoutSection, type Occupant, SECTION_EXAMPLES } from "@/lib/cabinet/layout";
import {
  type Walk,
  canGoBack,
  finishedRow,
  lastWine,
  markSaved,
  newWalk,
  parseWalk,
  stopWords,
  unsavedBottles,
  walkBack,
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
function walkThrough(section: LayoutSection, walk: Walk, kinds: ("photo" | "same" | "empty")[], occupants: Occupant[] = []): Walk {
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
    walk = walkThrough(rack, walk, ["empty"]);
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
  it("Empty moves on without a bottle", () => {
    const walk = walkThrough(rack, newWalk(10, 1), ["empty", "empty"]);
    expect(words(rack, walk)).toBe("Left rack · row 1 · left side · third back");
    expect(unsavedBottles(walk)).toHaveLength(0);
  });

  it("Same wine as the last one repeats the latest photo, past empty places, with no new photo", () => {
    let walk = newWalk(10, 1);
    expect(walkRecord(rack, walk, [], "same", key())).toBe(walk);
    expect(lastWine(walk)).toBeNull();
    walk = walkThrough(rack, walk, ["photo", "same", "empty", "same"]);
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
  it("takes bottles while it has room, then moves on; Empty moves on at once", () => {
    let walk = newWalk(11, 1);
    expect(words(bins, walk)).toBe("Floor · row 1 · bin");
    walk = walkThrough(bins, walk, ["photo"]);
    expect(words(bins, walk)).toBe("Floor · row 1 · bin");
    walk = walkThrough(bins, walk, ["same"]);
    expect(words(bins, walk)).toBe("Floor · row 2 · left side");
    const emptied = walkThrough(bins, newWalk(11, 1), ["photo", "empty"]);
    expect(words(bins, emptied)).toBe("Floor · row 2 · left side");
  });
});

describe("the confirm pass", () => {
  it("is offered once the walk moves past a row with bottles to check, or reaches the end", () => {
    let walk = walkThrough(rack, newWalk(10, 19), ["photo", "same", "photo", "empty", "photo"]);
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))).toBeNull();
    walk = walkThrough(rack, walk, ["photo"]);
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))?.number).toBe(19);
    walk = markSaved(walk);
    expect(finishedRow(rack, walk, walkStop(rack, walk, []))).toBeNull();
    walk = walkThrough(rack, walk, ["empty", "empty", "empty", "photo", "photo", "photo"]);
    expect(walkStop(rack, walk, [])).toBeNull();
    expect(finishedRow(rack, walk, null)?.number).toBe(21);
  });

  it("is not offered for a row of empty places", () => {
    const walk = walkThrough(rack, newWalk(10, 21), ["empty", "empty", "empty"]);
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
    const walk = walkThrough(rack, newWalk(10, 7), ["photo", "same", "empty"]);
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
