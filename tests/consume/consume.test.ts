// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { changeConsumed, consumeBottle, putBackBottle } from "@/lib/cellar/consume";
import { MAX_NOTE_LENGTH, dayKey, middayOf, parseConsumedChanges } from "@/lib/cellar/consumed-details";
import { cellarInventory } from "@/lib/cellar/inventory";
import { addBottle, createWine, getBottle, listBottles } from "@/lib/db";
import { winePage } from "@/lib/wines/page";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

// Original sample data; not a real wine.
const sample = { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021, country: "Australia", colour: "red" as const };
const NOW = new Date(2026, 11, 2, 19, 30);
const now = () => NOW;

/** A wine with bottles added a day apart, oldest first. */
function wineWith(bottles: number) {
  const wine = createWine(temp.db, sample);
  const ids = Array.from({ length: bottles }, (_, i) => addBottle(temp.db, { wineId: wine.id, addedAt: `2026-11-0${i + 1}T12:00:00.000Z` }).id);
  return { wineId: wine.id, ids };
}
const counts = (wineId: number) => ({
  inCellar: listBottles(temp.db, { wineId, status: "in_cellar" }).length,
  drunk: listBottles(temp.db, { wineId, status: "consumed" }).length,
});

describe("consumeBottle", () => {
  it("marks one bottle as drunk now and leaves the others in the cellar", () => {
    const { wineId, ids } = wineWith(3);
    const result = consumeBottle(temp.db, wineId, now);
    expect(result).toEqual({
      ok: true,
      bottle: { id: ids[0], wineId, consumedAt: NOW.toISOString(), drunkOn: "2026-12-02", rating: null, note: null },
      bottlesInCellar: 2,
    });
    expect(getBottle(temp.db, ids[0])).toMatchObject({ status: "consumed", consumedAt: NOW.toISOString() });
    expect(counts(wineId)).toEqual({ inCellar: 2, drunk: 1 });
  });

  it("takes the bottle that has been in the cellar longest, one per tap", () => {
    const { wineId, ids } = wineWith(3);
    const drunk = [1, 2, 3].map(() => {
      const result = consumeBottle(temp.db, wineId, now);
      return result.ok ? result.bottle.id : null;
    });
    expect(drunk).toEqual(ids);
    expect(counts(wineId)).toEqual({ inCellar: 0, drunk: 3 });
  });

  it("says so when there is nothing left to drink, or no such wine", () => {
    const { wineId } = wineWith(1);
    consumeBottle(temp.db, wineId, now);
    expect(consumeBottle(temp.db, wineId, now)).toEqual({ ok: false, reason: "none-in-cellar" });
    expect(consumeBottle(temp.db, 999, now)).toEqual({ ok: false, reason: "not-found" });
    expect(counts(wineId)).toEqual({ inCellar: 0, drunk: 1 });
  });

  it("only touches the wine it was asked about", () => {
    const first = wineWith(2);
    const other = createWine(temp.db, { ...sample, name: "Old Vine Grenache" });
    addBottle(temp.db, { wineId: other.id });
    consumeBottle(temp.db, first.wineId, now);
    expect(counts(other.id)).toEqual({ inCellar: 1, drunk: 0 });
  });

  it("changes the counts on the cellar list and the wine page", () => {
    const { wineId } = wineWith(2);
    const listed = () => cellarInventory(temp.db, NOW).find((wine) => wine.id === wineId)?.bottles;
    expect(listed()).toBe(2);

    consumeBottle(temp.db, wineId, now);
    expect(listed()).toBe(1);
    const page = winePage(temp.db, wineId, NOW)!;
    expect(page.bottles.map((bottle) => [bottle.inCellar, bottle.drunkOn])).toEqual([
      [true, null],
      [false, "2026-12-02"],
    ]);

    // The last bottle drunk: the wine leaves the cellar list but keeps its page.
    consumeBottle(temp.db, wineId, now);
    expect(listed()).toBeUndefined();
    expect(winePage(temp.db, wineId, NOW)!.bottles.filter((bottle) => !bottle.inCellar)).toHaveLength(2);
  });
});

describe("putBackBottle (undo)", () => {
  it("puts the bottle back as if it had never been drunk", () => {
    const { wineId, ids } = wineWith(2);
    consumeBottle(temp.db, wineId, now);
    changeConsumed(temp.db, ids[0], { rating: 4, note: "Good with the lamb." });

    expect(putBackBottle(temp.db, ids[0])).toEqual({ ok: true, wineId, bottlesInCellar: 2 });
    expect(getBottle(temp.db, ids[0])).toMatchObject({ status: "in_cellar", consumedAt: null, rating: null, note: null, addedAt: "2026-11-01T12:00:00.000Z" });
    expect(counts(wineId)).toEqual({ inCellar: 2, drunk: 0 });
  });

  it("brings a wine whose last bottle was drunk back onto the cellar list", () => {
    const { wineId, ids } = wineWith(1);
    consumeBottle(temp.db, wineId, now);
    expect(cellarInventory(temp.db, NOW)).toHaveLength(0);
    putBackBottle(temp.db, ids[0]);
    expect(cellarInventory(temp.db, NOW).map((wine) => [wine.id, wine.bottles])).toEqual([[wineId, 1]]);
  });

  it("changes nothing on a second undo, and says so when there is no such bottle", () => {
    const { wineId, ids } = wineWith(2);
    consumeBottle(temp.db, wineId, now);
    putBackBottle(temp.db, ids[0]);
    expect(putBackBottle(temp.db, ids[0])).toEqual({ ok: true, wineId, bottlesInCellar: 2 });
    expect(putBackBottle(temp.db, 999)).toEqual({ ok: false, reason: "not-found" });
  });

  it("drinks the same bottle again after an undo", () => {
    const { wineId, ids } = wineWith(2);
    consumeBottle(temp.db, wineId, now);
    putBackBottle(temp.db, ids[0]);
    const again = consumeBottle(temp.db, wineId, now);
    expect(again.ok && again.bottle.id).toBe(ids[0]);
    expect(counts(wineId)).toEqual({ inCellar: 1, drunk: 1 });
  });
});

describe("changeConsumed", () => {
  it("sets the day, the rating and the note, each on its own", () => {
    const { wineId, ids } = wineWith(1);
    consumeBottle(temp.db, wineId, now);

    const rated = changeConsumed(temp.db, ids[0], { rating: 5 });
    expect(rated).toMatchObject({ ok: true, bottle: { rating: 5, note: null, consumedAt: NOW.toISOString() }, bottlesInCellar: 0 });

    const noted = changeConsumed(temp.db, ids[0], { note: "Opened for the birthday." });
    expect(noted).toMatchObject({ ok: true, bottle: { rating: 5, note: "Opened for the birthday." } });

    const moved = changeConsumed(temp.db, ids[0], { drunkOn: "2026-11-28" });
    expect(moved).toMatchObject({ ok: true, bottle: { drunkOn: "2026-11-28", rating: 5, note: "Opened for the birthday." } });
    expect(getBottle(temp.db, ids[0])!.consumedAt).toBe(new Date(2026, 10, 28, 12).toISOString());

    expect(changeConsumed(temp.db, ids[0], { rating: null, note: null })).toMatchObject({ ok: true, bottle: { rating: null, note: null, drunkOn: "2026-11-28" } });
  });

  it("leaves the exact time alone when the day is the one it already has", () => {
    const { wineId, ids } = wineWith(1);
    consumeBottle(temp.db, wineId, now);
    changeConsumed(temp.db, ids[0], { drunkOn: "2026-12-02", rating: 3 });
    expect(getBottle(temp.db, ids[0])).toMatchObject({ consumedAt: NOW.toISOString(), rating: 3 });
  });

  it("refuses a bottle that is still in the cellar, or is not there at all", () => {
    const { ids } = wineWith(1);
    expect(changeConsumed(temp.db, ids[0], { rating: 4 })).toEqual({ ok: false, reason: "not-drunk" });
    expect(getBottle(temp.db, ids[0])!.rating).toBeNull();
    expect(changeConsumed(temp.db, 999, { rating: 4 })).toEqual({ ok: false, reason: "not-found" });
  });
});

describe("parseConsumedChanges", () => {
  const parse = (input: unknown) => parseConsumedChanges(input, NOW);

  it("takes a day, a rating and a note, and leaves out what was not sent", () => {
    expect(parse({ drunkOn: "2026-11-30", rating: 4, note: "  Lovely.  " })).toEqual({
      ok: true,
      changes: { drunkOn: "2026-11-30", rating: 4, note: "Lovely." },
    });
    expect(parse({ rating: 1 })).toEqual({ ok: true, changes: { rating: 1 } });
    expect(parse({})).toEqual({ ok: true, changes: {} });
  });

  it("treats an empty rating or note as none", () => {
    expect(parse({ rating: null, note: "   " })).toEqual({ ok: true, changes: { rating: null, note: null } });
    expect(parse({ rating: "", note: null })).toEqual({ ok: true, changes: { rating: null, note: null } });
  });

  it.each([0, 6, 2.5, "4", true, Number.NaN])("refuses a rating of %s", (rating) => {
    expect(parse({ rating })).toEqual({ ok: false, errors: { rating: "Give a rating from 1 to 5." } });
  });

  it.each(["", "yesterday", "2026-02-31", "2026-13-01", "02/12/2026", 20261202, null])("refuses %s as a day", (drunkOn) => {
    expect(parse({ drunkOn })).toEqual({ ok: false, errors: { drunkOn: "Give the day it was opened." } });
  });

  it("allows today and tomorrow (a phone a time zone ahead), not later, and not before 1900", () => {
    expect(parse({ drunkOn: "2026-12-02" })).toMatchObject({ ok: true });
    expect(parse({ drunkOn: "2026-12-03" })).toMatchObject({ ok: true });
    expect(parse({ drunkOn: "2026-12-04" })).toEqual({ ok: false, errors: { drunkOn: "That day has not come yet." } });
    expect(parse({ drunkOn: "1899-12-31" })).toEqual({ ok: false, errors: { drunkOn: "Keep this to 1900 or later." } });
  });

  it("refuses a note that is too long or is not text, naming every mistake at once", () => {
    expect(parse({ note: "a".repeat(MAX_NOTE_LENGTH) })).toMatchObject({ ok: true });
    expect(parse({ note: "a".repeat(MAX_NOTE_LENGTH + 1), rating: 9 })).toEqual({
      ok: false,
      errors: { note: `Keep the note to ${MAX_NOTE_LENGTH} characters or fewer.`, rating: "Give a rating from 1 to 5." },
    });
    expect(parse({ note: 12 })).toEqual({ ok: false, errors: { note: "Write the note as text." } });
  });

  it.each([null, "x", 3, []])("refuses %s as the changes", (input) => {
    expect(parse(input)).toEqual({ ok: false, errors: {} });
  });

  it("reads days where the app runs", () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(middayOf("2026-01-05")).toEqual(new Date(2026, 0, 5, 12));
    expect(middayOf("2026-1-5")).toBeNull();
  });
});
