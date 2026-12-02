// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Db,
  addBottle,
  addPhoto,
  addResearch,
  createEvent,
  createWine,
  getBottle,
  getEvent,
  getLatestResearch,
  getResearchOverride,
  listResearchOverrides,
  listWineIdsInCellar,
  saveResearchOverride,
  getWine,
  listBottles,
  listEventBottles,
  listEvents,
  listPhotos,
  listResearch,
  listWines,
  setEventBottles,
  updateBottle,
  updateEvent,
  updatePhoto,
  updateResearch,
  updateWine,
} from "@/lib/db";
import { type TempDatabase, openTempDatabase, tickingClock } from "./helpers";

// All sample wines here are invented.

let temp: TempDatabase;
let db: Db;
beforeEach(() => {
  temp = openTempDatabase();
  db = temp.db;
});
afterEach(() => temp.cleanup());

describe("wines", () => {
  it("creates a wine with every field and reads it back", () => {
    const clock = tickingClock();
    const wine = createWine(
      db,
      {
        producer: "Hollow Oak",
        name: "Ridge Block Syrah",
        vintage: 2019,
        appellation: "Sta. Rita Hills",
        region: "California",
        country: "United States",
        grapes: ["Syrah", "Viognier"],
        colour: "red",
        style: "still",
        lat: 34.65,
        lng: -120.3,
      },
      clock,
    );

    expect(wine.id).toBeGreaterThan(0);
    expect(wine.createdAt).toBe("2026-11-30T18:00:00.000Z");
    expect(wine.updatedAt).toBe(wine.createdAt);
    expect(getWine(db, wine.id)).toEqual(wine);
    expect(getWine(db, wine.id)?.grapes).toEqual(["Syrah", "Viognier"]);
  });

  it("stores a non-vintage wine with a null vintage and no grapes", () => {
    const wine = createWine(db, { producer: "Maison Clairette", name: "Brut Réserve", colour: "white" });
    expect(wine.vintage).toBeNull();
    expect(wine.grapes).toEqual([]);
    expect(wine.appellation).toBeNull();
  });

  it("lists by producer, then name, then vintage", () => {
    createWine(db, { producer: "Tidewater", name: "Chardonnay", vintage: 2022 });
    createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2020 });
    createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2018 });
    createWine(db, { producer: "Hollow Oak", name: "Grenache", vintage: 2021 });

    expect(listWines(db).map((w) => `${w.producer} ${w.name} ${w.vintage}`)).toEqual([
      "Hollow Oak Grenache 2021",
      "Hollow Oak Syrah 2018",
      "Hollow Oak Syrah 2020",
      "Tidewater Chardonnay 2022",
    ]);
  });

  it("updates only the given fields and bumps updatedAt", () => {
    const clock = tickingClock();
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019, country: "France" }, clock);
    const updated = updateWine(db, wine.id, { vintage: 2020, country: "United States" }, clock);

    expect(updated).toMatchObject({ producer: "Hollow Oak", name: "Syrah", vintage: 2020, country: "United States" });
    expect(updated?.createdAt).toBe(wine.createdAt);
    expect(updated?.updatedAt).toBe("2026-11-30T18:01:00.000Z");
    expect(updateWine(db, 9999, { name: "Nothing" })).toBeUndefined();
  });

  it("rejects a colour outside the allowed set", () => {
    expect(() =>
      createWine(db, { producer: "Hollow Oak", name: "Syrah", colour: "purple" as never }),
    ).toThrow();
  });
});

describe("bottles", () => {
  it("adds bottles in the cellar by default and filters by wine and status", () => {
    const clock = tickingClock();
    const syrah = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const chard = createWine(db, { producer: "Tidewater", name: "Chardonnay", vintage: 2022 });
    const a = addBottle(db, { wineId: syrah.id }, clock);
    const b = addBottle(db, { wineId: syrah.id }, clock);
    const c = addBottle(db, { wineId: chard.id }, clock);

    expect(a).toMatchObject({ status: "in_cellar", consumedAt: null, rating: null, note: null });
    expect(listBottles(db).map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    expect(listBottles(db, { wineId: syrah.id }).map((x) => x.id)).toEqual([a.id, b.id]);

    updateBottle(db, b.id, { status: "consumed", consumedAt: "2026-12-01T03:00:00.000Z" });
    expect(listBottles(db, { status: "in_cellar" }).map((x) => x.id)).toEqual([a.id, c.id]);
    expect(listBottles(db, { wineId: syrah.id, status: "consumed" }).map((x) => x.id)).toEqual([b.id]);
  });

  it("marks a bottle consumed with a rating and note, and can undo it", () => {
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const bottle = addBottle(db, { wineId: wine.id });

    const consumed = updateBottle(db, bottle.id, {
      status: "consumed",
      consumedAt: "2026-12-01T03:00:00.000Z",
      rating: 4,
      note: "Lovely with the roast.",
    });
    expect(consumed).toMatchObject({ status: "consumed", rating: 4, note: "Lovely with the roast." });

    const undone = updateBottle(db, bottle.id, { status: "in_cellar", consumedAt: null, rating: null, note: null });
    expect(undone).toMatchObject({ status: "in_cellar", consumedAt: null, rating: null, note: null });
    expect(getBottle(db, bottle.id)).toEqual(undone);
  });

  it("rejects a rating outside 1 to 5, an unknown status, and an unknown wine", () => {
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const bottle = addBottle(db, { wineId: wine.id });

    expect(() => updateBottle(db, bottle.id, { rating: 6 })).toThrow();
    expect(() => updateBottle(db, bottle.id, { rating: 0 })).toThrow();
    expect(() => updateBottle(db, bottle.id, { status: "lost" as never })).toThrow();
    expect(() => addBottle(db, { wineId: 9999 })).toThrow();
  });
});

describe("research", () => {
  it("stores a result with sources and returns the latest first", () => {
    const clock = tickingClock();
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });

    const first = addResearch(
      db,
      {
        wineId: wine.id,
        readyFrom: 2024,
        peak: 2028,
        drinkBy: 2034,
        rung: 3,
        confidence: "low",
        reason: "Based on the grape and the appellation.",
        sources: [{ title: "Sample source", url: "https://example.com/syrah" }],
        createdBy: "demo@example.com",
      },
      clock,
    );
    const second = addResearch(
      db,
      {
        wineId: wine.id,
        readyFrom: 2025,
        peak: 2029,
        drinkBy: 2033,
        rung: 1,
        confidence: "high",
        reason: "A published window for this wine and vintage.",
      },
      clock,
    );

    expect(first.sources).toEqual([{ title: "Sample source", url: "https://example.com/syrah" }]);
    expect(first).toMatchObject({ overridden: false, createdBy: "demo@example.com" });
    expect(second).toMatchObject({ sources: [], createdBy: null });
    expect(listResearch(db, wine.id).map((r) => r.id)).toEqual([second.id, first.id]);
    expect(getLatestResearch(db, wine.id)?.id).toBe(second.id);
    expect(getLatestResearch(db, 9999)).toBeUndefined();
  });

  it("corrects a stored result", () => {
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const result = addResearch(db, {
      wineId: wine.id,
      readyFrom: 2024,
      peak: 2028,
      drinkBy: 2034,
      rung: 2,
      confidence: "medium",
      reason: "Other vintages of this wine.",
    });

    const updated = updateResearch(db, result.id, { drinkBy: 2031 });
    expect(updated).toMatchObject({ readyFrom: 2024, drinkBy: 2031, overridden: false, rung: 2 });
  });

  it("keeps dates set by hand apart from the research, newest in force, every change kept", () => {
    const clock = tickingClock();
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const other = createWine(db, { producer: "Hollow Oak", name: "Viognier", vintage: 2022 });
    const looked = addResearch(
      db,
      { wineId: wine.id, readyFrom: 2024, peak: 2028, drinkBy: 2034, rung: 2, confidence: "medium", reason: "Other vintages." },
      clock,
    );
    expect(getResearchOverride(db, wine.id)).toBeUndefined();

    const first = saveResearchOverride(
      db,
      { wineId: wine.id, readyFrom: null, peak: null, drinkBy: 2031, createdBy: "demo@example.com" },
      clock,
    );
    const second = saveResearchOverride(db, { wineId: wine.id, readyFrom: 2025, peak: null, drinkBy: 2031 }, clock);

    expect(first).toMatchObject({ wineId: wine.id, readyFrom: null, peak: null, drinkBy: 2031, createdBy: "demo@example.com" });
    expect(getResearchOverride(db, wine.id)).toEqual(second);
    expect(second).toMatchObject({ readyFrom: 2025, drinkBy: 2031, createdBy: null });
    expect(listResearchOverrides(db, wine.id).map((o) => o.id)).toEqual([second.id, first.id]);
    expect(getResearchOverride(db, other.id)).toBeUndefined();

    // The research itself is untouched, and hand rows never pass for research.
    expect(listResearch(db, wine.id)).toEqual([looked]);
    expect(getLatestResearch(db, wine.id)).toEqual(looked);
  });

  it("lists the wines that have a bottle in the cellar", () => {
    const drunk = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const kept = createWine(db, { producer: "Hollow Oak", name: "Viognier", vintage: 2022 });
    createWine(db, { producer: "Hollow Oak", name: "Rosé", vintage: 2024 });
    addBottle(db, { wineId: drunk.id, status: "consumed" });
    addBottle(db, { wineId: kept.id });
    addBottle(db, { wineId: kept.id });
    addBottle(db, { wineId: kept.id, status: "consumed" });

    expect(listWineIdsInCellar(db)).toEqual([kept.id]);
  });

  it("rejects a rung outside 1 to 4 and an unknown confidence", () => {
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const base = { wineId: wine.id, reason: "Style rules." };
    expect(() => addResearch(db, { ...base, rung: 5 as never, confidence: "low" })).toThrow();
    expect(() => addResearch(db, { ...base, rung: 4, confidence: "certain" as never })).toThrow();
  });
});

describe("photos", () => {
  it("adds, lists and updates photos for a bottle", () => {
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const bottle = addBottle(db, { wineId: wine.id });
    const other = addBottle(db, { wineId: wine.id });

    const front = addPhoto(db, { bottleId: bottle.id, path: "photos/front.jpg" });
    addPhoto(db, { bottleId: bottle.id, path: "photos/back.jpg" });
    addPhoto(db, { bottleId: other.id, path: "photos/other.jpg" });

    expect(listPhotos(db, bottle.id).map((p) => p.path)).toEqual(["photos/front.jpg", "photos/back.jpg"]);
    expect(updatePhoto(db, front.id, { path: "photos/front-small.jpg" })?.path).toBe("photos/front-small.jpg");
  });
});

describe("events", () => {
  it("creates, lists newest first, and updates events", () => {
    const dinner = createEvent(db, { name: "Sunday dinner", date: "2026-11-29" });
    const birthday = createEvent(db, { name: "Birthday", date: "2026-12-12", note: "Eight guests." });

    expect(listEvents(db).map((e) => e.name)).toEqual(["Birthday", "Sunday dinner"]);
    expect(updateEvent(db, dinner.id, { name: "Sunday roast" })).toMatchObject({
      name: "Sunday roast",
      date: "2026-11-29",
    });
    expect(getEvent(db, birthday.id)?.note).toBe("Eight guests.");
  });

  it("replaces the bottles opened at an event", () => {
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const [a, b, c] = [1, 2, 3].map(() => addBottle(db, { wineId: wine.id }));
    const event = createEvent(db, { name: "Sunday dinner", date: "2026-11-29" });

    setEventBottles(db, event.id, [a.id, b.id, b.id]);
    expect(listEventBottles(db, event.id).map((x) => x.id)).toEqual([a.id, b.id]);

    setEventBottles(db, event.id, [c.id]);
    expect(listEventBottles(db, event.id).map((x) => x.id)).toEqual([c.id]);

    setEventBottles(db, event.id, []);
    expect(listEventBottles(db, event.id)).toEqual([]);
  });
});

describe("foreign keys", () => {
  it("removes a wine's bottles, research and photos with the wine", () => {
    const wine = createWine(db, { producer: "Hollow Oak", name: "Syrah", vintage: 2019 });
    const bottle = addBottle(db, { wineId: wine.id });
    addPhoto(db, { bottleId: bottle.id, path: "photos/front.jpg" });
    addResearch(db, { wineId: wine.id, rung: 4, confidence: "low", reason: "Style rules." });

    db.run(`delete from wines where id = ${wine.id}`);

    expect(listBottles(db)).toEqual([]);
    expect(listPhotos(db, bottle.id)).toEqual([]);
    expect(listResearch(db, wine.id)).toEqual([]);
  });
});
