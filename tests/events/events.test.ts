// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { consumeBottle, putBackBottle } from "@/lib/cellar/consume";
import { addBottle, createWine, deleteBottle, getBottle, listBottles, listEventLinks, listEvents } from "@/lib/db";
import type { EventDetails } from "@/lib/events/details";
import { DRUNK_CHOICES, changeEvent, eventChoices, eventDay, eventList, eventView, removeEvent, saveEvent } from "@/lib/events/events";
import { logBottles, logEntries } from "@/lib/log/read";
import { filterLog, NO_LOG_FILTERS } from "@/lib/log/log";
import { winePage } from "@/lib/wines/page";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const NOW = new Date(2026, 11, 2, 19, 30);
const now = () => NOW;

/** Original sample wines; not real producers. Bottles are added a day apart, oldest first. */
function wine(name: string, bottles: number, drunk = 0) {
  const made = createWine(temp.db, { producer: "Hollow Oak Cellars", name, vintage: 2021 });
  const ids = Array.from({ length: bottles }, (_, i) => addBottle(temp.db, { wineId: made.id, addedAt: `2026-11-0${i + 1}T12:00:00.000Z` }).id);
  const drunkIds = Array.from({ length: drunk }, () => {
    const result = consumeBottle(temp.db, made.id, () => new Date(2026, 10, 20, 20));
    if (!result.ok) throw new Error("no bottle to drink");
    return result.bottle.id;
  });
  return { wineId: made.id, ids, drunkIds };
}
const details = (changes: Partial<EventDetails> = {}): EventDetails => ({
  name: "Sunday dinner",
  date: "2026-11-29",
  note: null,
  bottleIds: [],
  open: [],
  ...changes,
});
const save = (changes: Partial<EventDetails> = {}) => {
  const saved = saveEvent(temp.db, details(changes), now);
  if (!saved.ok) throw new Error("did not save");
  return saved.event;
};
const inCellar = (wineId: number) => listBottles(temp.db, { wineId, status: "in_cellar" }).length;

describe("saveEvent (create)", () => {
  it("saves an event with its day, a note and no bottles", () => {
    const saved = saveEvent(temp.db, details({ note: "Six of us." }), now);
    expect(saved).toEqual({
      ok: true,
      event: { id: expect.any(Number), name: "Sunday dinner", date: "2026-11-29", day: "November 29, 2026", note: "Six of us.", bottles: [] },
    });
  });

  it("holds bottles already marked as drunk, leaving their day alone", () => {
    const syrah = wine("Estate Syrah", 3, 2);
    const before = getBottle(temp.db, syrah.drunkIds[0])!.consumedAt;
    const event = save({ bottleIds: syrah.drunkIds });

    expect(event.bottles).toEqual(
      syrah.drunkIds.map((bottleId) => ({ bottleId, wineId: syrah.wineId, wine: "Hollow Oak Cellars Estate Syrah 2021", drunkDay: "November 20, 2026", rating: null })),
    );
    expect(getBottle(temp.db, syrah.drunkIds[0])!.consumedAt).toBe(before);
    expect(inCellar(syrah.wineId)).toBe(1);
  });

  it("takes bottles from the cellar, oldest first, and marks them as drunk at midday on the day of the event", () => {
    const syrah = wine("Estate Syrah", 3);
    const event = save({ open: [{ wineId: syrah.wineId, bottles: 2 }] });

    expect(event.bottles.map((bottle) => bottle.bottleId)).toEqual([syrah.ids[0], syrah.ids[1]]);
    expect(event.bottles[0].drunkDay).toBe("November 29, 2026");
    expect(getBottle(temp.db, syrah.ids[0])).toMatchObject({ status: "consumed", consumedAt: new Date(2026, 10, 29, 12).toISOString() });
    expect(getBottle(temp.db, syrah.ids[2])).toMatchObject({ status: "in_cellar", consumedAt: null });
    expect(inCellar(syrah.wineId)).toBe(1);
  });

  it("marks bottles as drunk now when the event is today", () => {
    const syrah = wine("Estate Syrah", 1);
    save({ date: "2026-12-02", open: [{ wineId: syrah.wineId, bottles: 1 }] });
    expect(getBottle(temp.db, syrah.ids[0])!.consumedAt).toBe(NOW.toISOString());
  });

  it("lists the bottles by wine", () => {
    const syrah = wine("Syrah", 1);
    const albarino = wine("Albariño", 2);
    const event = save({ open: [{ wineId: syrah.wineId, bottles: 1 }, { wineId: albarino.wineId, bottles: 2 }] });
    expect(event.bottles.map((bottle) => bottle.wine)).toEqual([
      "Hollow Oak Cellars Albariño 2021",
      "Hollow Oak Cellars Albariño 2021",
      "Hollow Oak Cellars Syrah 2021",
    ]);
  });

  it("refuses more bottles than the cellar holds, and saves nothing at all", () => {
    const syrah = wine("Estate Syrah", 2);
    const rose = wine("Rosé", 1);
    const saved = saveEvent(temp.db, details({ open: [{ wineId: syrah.wineId, bottles: 2 }, { wineId: rose.wineId, bottles: 2 }] }), now);

    expect(saved).toEqual({ ok: false, reason: "bottles", error: "There is only 1 bottle of Hollow Oak Cellars Rosé 2021 in the cellar." });
    expect(listEvents(temp.db)).toEqual([]);
    expect(inCellar(syrah.wineId)).toBe(2);
    expect(inCellar(rose.wineId)).toBe(1);
  });

  it("refuses a wine that is not on the list, a bottle still in the cellar and a bottle that does not exist", () => {
    const syrah = wine("Estate Syrah", 1);
    expect(saveEvent(temp.db, details({ open: [{ wineId: 999, bottles: 1 }] }), now)).toMatchObject({ ok: false, reason: "bottles", error: "One of those wines is no longer on the list." });
    for (const id of [syrah.ids[0], 999]) {
      expect(saveEvent(temp.db, details({ bottleIds: [id] }), now)).toMatchObject({ ok: false, reason: "bottles", error: expect.stringContaining("no longer marked as opened") });
    }
    expect(listEvents(temp.db)).toEqual([]);
  });

  it("refuses a bottle that already belongs to another event", () => {
    const syrah = wine("Estate Syrah", 2, 1);
    save({ bottleIds: syrah.drunkIds });
    const second = saveEvent(temp.db, details({ name: "Birthday", bottleIds: syrah.drunkIds }), now);
    expect(second).toEqual({ ok: false, reason: "bottles", error: "One of those bottles already belongs to another event." });
    expect(listEvents(temp.db)).toHaveLength(1);
  });
});

describe("eventView and eventList (read)", () => {
  it("gives nothing for an event that is not there", () => {
    expect(eventView(temp.db, 1)).toBeUndefined();
    expect(eventList(temp.db)).toEqual([]);
  });

  it("lists events the latest first, with how many bottles each had", () => {
    const syrah = wine("Estate Syrah", 3);
    const dinner = save({ open: [{ wineId: syrah.wineId, bottles: 2 }] });
    const birthday = save({ name: "Birthday", date: "2026-12-01" });
    const old = save({ name: "Harvest supper", date: "2025-10-04" });

    expect(eventList(temp.db)).toEqual([
      { id: birthday.id, name: "Birthday", date: "2026-12-01", day: "December 1, 2026", bottles: 0 },
      { id: dinner.id, name: "Sunday dinner", date: "2026-11-29", day: "November 29, 2026", bottles: 2 },
      { id: old.id, name: "Harvest supper", date: "2025-10-04", day: "October 4, 2025", bottles: 0 },
    ]);
  });

  it("puts a day into words, and gives nothing for a day it cannot read", () => {
    expect(eventDay("2026-11-29")).toBe("November 29, 2026");
    expect(eventDay("soon")).toBe("");
  });
});

describe("changeEvent (update)", () => {
  it("changes the name, the day and the note, and leaves the bottles' own day alone", () => {
    const syrah = wine("Estate Syrah", 1);
    const event = save({ open: [{ wineId: syrah.wineId, bottles: 1 }] });
    const changed = changeEvent(temp.db, event.id, details({ name: "Sunday roast", date: "2026-11-28", note: "Rain.", bottleIds: [syrah.ids[0]] }), now);

    expect(changed).toMatchObject({ ok: true, event: { id: event.id, name: "Sunday roast", date: "2026-11-28", day: "November 28, 2026", note: "Rain." } });
    expect(eventView(temp.db, event.id)!.bottles.map((bottle) => bottle.bottleId)).toEqual([syrah.ids[0]]);
    expect(getBottle(temp.db, syrah.ids[0])!.consumedAt).toBe(new Date(2026, 10, 29, 12).toISOString());
  });

  it("adds bottles, from the cellar and already drunk, and takes one out, which stays drunk", () => {
    const syrah = wine("Estate Syrah", 4, 2);
    const event = save({ bottleIds: [syrah.drunkIds[0]] });
    const changed = changeEvent(temp.db, event.id, details({ bottleIds: [syrah.drunkIds[1]], open: [{ wineId: syrah.wineId, bottles: 1 }] }), now);

    expect(changed.ok && changed.event.bottles.map((bottle) => bottle.bottleId)).toEqual([syrah.drunkIds[1], syrah.ids[2]]);
    expect(getBottle(temp.db, syrah.drunkIds[0])).toMatchObject({ status: "consumed" });
    expect(inCellar(syrah.wineId)).toBe(1);
  });

  it("refuses a bottle from another event and changes nothing", () => {
    const syrah = wine("Estate Syrah", 2, 2);
    const dinner = save({ bottleIds: [syrah.drunkIds[0]] });
    const birthday = save({ name: "Birthday", bottleIds: [syrah.drunkIds[1]] });

    const changed = changeEvent(temp.db, birthday.id, details({ name: "Renamed", bottleIds: syrah.drunkIds }), now);
    expect(changed).toMatchObject({ ok: false, reason: "bottles" });
    expect(eventView(temp.db, birthday.id)).toMatchObject({ name: "Birthday", bottles: [{ bottleId: syrah.drunkIds[1] }] });
    expect(eventView(temp.db, dinner.id)!.bottles).toHaveLength(1);
  });

  it("says when the event is not there", () => {
    expect(changeEvent(temp.db, 41, details(), now)).toEqual({ ok: false, reason: "not-found" });
  });
});

describe("removeEvent (delete)", () => {
  it("deletes the event and leaves its bottles drunk and free for another event", () => {
    const syrah = wine("Estate Syrah", 2);
    const event = save({ open: [{ wineId: syrah.wineId, bottles: 1 }] });

    expect(removeEvent(temp.db, event.id)).toBe(true);
    expect(eventView(temp.db, event.id)).toBeUndefined();
    expect(listEventLinks(temp.db)).toEqual([]);
    expect(getBottle(temp.db, syrah.ids[0])).toMatchObject({ status: "consumed" });
    expect(eventChoices(temp.db).drunk.map((bottle) => bottle.bottleId)).toEqual([syrah.ids[0]]);
  });

  it("says when there was nothing to delete", () => {
    expect(removeEvent(temp.db, 41)).toBe(false);
  });
});

describe("bottles that change after the event", () => {
  it("a bottle put back in the cellar leaves its event", () => {
    const syrah = wine("Estate Syrah", 2);
    const event = save({ open: [{ wineId: syrah.wineId, bottles: 2 }] });
    putBackBottle(temp.db, syrah.ids[0]);

    expect(eventView(temp.db, event.id)!.bottles.map((bottle) => bottle.bottleId)).toEqual([syrah.ids[1]]);
    // Drunk again later, it does not come back to the event by itself.
    consumeBottle(temp.db, syrah.wineId, now);
    expect(eventView(temp.db, event.id)!.bottles).toHaveLength(1);
  });

  it("a deleted bottle leaves its event", () => {
    const syrah = wine("Estate Syrah", 1);
    const event = save({ open: [{ wineId: syrah.wineId, bottles: 1 }] });
    deleteBottle(temp.db, syrah.ids[0]);
    expect(eventView(temp.db, event.id)!.bottles).toEqual([]);
  });
});

describe("eventChoices", () => {
  it("offers drunk bottles that are in no event, the latest drunk first, and wines in the cellar A to Z", () => {
    const syrah = wine("Syrah", 3, 1);
    const albarino = wine("Albariño", 2);
    wine("Gone", 1, 1);
    const later = consumeBottle(temp.db, albarino.wineId, () => new Date(2026, 10, 25, 20));
    save({ bottleIds: syrah.drunkIds });

    const choices = eventChoices(temp.db);
    expect(choices.cellar).toEqual([
      { wineId: albarino.wineId, wine: "Hollow Oak Cellars Albariño 2021", bottles: 1 },
      { wineId: syrah.wineId, wine: "Hollow Oak Cellars Syrah 2021", bottles: 2 },
    ]);
    expect(choices.drunk.map((bottle) => [bottle.wine, bottle.drunkDay])).toEqual([
      ["Hollow Oak Cellars Albariño 2021", "November 25, 2026"],
      ["Hollow Oak Cellars Gone 2021", "November 20, 2026"],
    ]);
    expect(later.ok && choices.drunk[0].bottleId === later.bottle.id).toBe(true);
  });

  it("offers only the most recently drunk bottles", () => {
    const made = createWine(temp.db, { producer: "Hollow Oak Cellars", name: "House Red", vintage: null });
    for (let i = 0; i < DRUNK_CHOICES + 5; i++) {
      addBottle(temp.db, { wineId: made.id, status: "consumed", consumedAt: new Date(2026, 0, 1 + i, 12).toISOString() });
    }
    const { drunk } = eventChoices(temp.db);
    expect(drunk).toHaveLength(DRUNK_CHOICES);
    expect(drunk[0].drunkDay).toBe("February 24, 2026");
  });
});

describe("events in the log and on the wine page", () => {
  it("shows the event on each of its bottles in the log, and finds them by its name", () => {
    const syrah = wine("Estate Syrah", 3, 1);
    const event = save({ name: "Harvest supper", open: [{ wineId: syrah.wineId, bottles: 1 }] });

    const log = logBottles(temp.db);
    expect(log.map((bottle) => [bottle.bottleId, bottle.inCellar, bottle.event])).toEqual([
      [syrah.ids[0], false, null],
      [syrah.ids[1], false, { id: event.id, name: "Harvest supper" }],
      [syrah.ids[2], true, null],
    ]);
    expect(filterLog(log, { ...NO_LOG_FILTERS, search: "harvest" }).map((bottle) => bottle.bottleId)).toEqual([syrah.ids[1]]);
    // The export is unchanged: one line per bottle, with no event.
    expect(logEntries(temp.db)[1]).not.toHaveProperty("event");
  });

  it("shows a wine's events on its page, the latest first, and each bottle's event", () => {
    const syrah = wine("Estate Syrah", 4);
    const other = wine("Rosé", 1);
    const dinner = save({ open: [{ wineId: syrah.wineId, bottles: 2 }, { wineId: other.wineId, bottles: 1 }] });
    const birthday = save({ name: "Birthday", date: "2026-12-01", open: [{ wineId: syrah.wineId, bottles: 1 }] });

    const page = winePage(temp.db, syrah.wineId, NOW)!;
    expect(page.events).toEqual([
      { id: birthday.id, name: "Birthday", day: "December 1, 2026", bottles: 1 },
      { id: dinner.id, name: "Sunday dinner", day: "November 29, 2026", bottles: 2 },
    ]);
    expect(page.bottles.map((bottle) => [bottle.inCellar, bottle.event?.name ?? null])).toEqual([
      [true, null],
      [false, "Birthday"],
      [false, "Sunday dinner"],
      [false, "Sunday dinner"],
    ]);
    expect(winePage(temp.db, other.wineId, NOW)!.events).toEqual([{ id: dinner.id, name: "Sunday dinner", day: "November 29, 2026", bottles: 1 }]);
  });

  it("has no events for a wine that was never opened at one", () => {
    const syrah = wine("Estate Syrah", 1, 1);
    expect(winePage(temp.db, syrah.wineId, NOW)).toMatchObject({ events: [], bottles: [{ event: null }] });
  });
});
