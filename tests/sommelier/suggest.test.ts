// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AiProvider, CellarBottle, Occasion, RecommendationPick } from "@/lib/ai/types";
import { createStubProvider } from "@/lib/ai/stub";
import { type WineInput, addBottle, addResearch, createWine, updateBottle } from "@/lib/db";
import { setOwnDates } from "@/lib/research/override";
import { MAX_SUGGESTIONS, bottlesOnOffer, suggestBottles } from "@/lib/sommelier/suggest";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

const TODAY = new Date(2026, 11, 2);

/** A wine with bottles in the cellar and, optionally, a researched window. Original sample data. */
function stock(producer: string, bottles: number, window?: [number, number, number], details: Partial<WineInput> = {}) {
  const { db } = temp;
  const wine = createWine(db, { producer, name: "Reserve", vintage: 2019, colour: "red", country: "Portugal", ...details });
  const added = Array.from({ length: bottles }, () => addBottle(db, { wineId: wine.id }));
  if (window) {
    const [readyFrom, peak, drinkBy] = window;
    addResearch(db, { wineId: wine.id, readyFrom, peak, drinkBy, rung: 2, confidence: "medium", reason: "Sample." });
  }
  return { wine, bottles: added };
}

/** A provider whose `recommend` answers whatever the test says, and remembers what it was asked. */
function scripted(answer: (cellar: CellarBottle[]) => RecommendationPick[] | Promise<RecommendationPick[]>) {
  const asked: { cellar: CellarBottle[]; occasion: Occasion }[] = [];
  const provider: AiProvider = {
    ...createStubProvider(),
    name: "scripted",
    async recommend(cellar, occasion) {
      asked.push({ cellar, occasion });
      return { picks: await answer(cellar) };
    },
  };
  return { provider, asked };
}

const stub = createStubProvider();
const DINNER: Occasion = { description: "Dinner" };

describe("bottlesOnOffer", () => {
  it("offers one bottle of each wine in the cellar, with its status and details, most urgent first", () => {
    const hold = stock("Hold House", 2, [2030, 2034, 2040]);
    const peak = stock("Peak Point", 3, [2022, 2026, 2032], { style: "sparkling", grapes: ["Baga"], appellation: "Bairrada", region: "Beiras" });
    const fresh = stock("New Arrival", 1);
    const gone = stock("All Gone", 1, [2022, 2026, 2032]);
    updateBottle(temp.db, gone.bottles[0].id, { status: "consumed", consumedAt: "2026-11-30" });
    // The first bottle of the Peak wine has been drunk: the next one stands for it.
    updateBottle(temp.db, peak.bottles[0].id, { status: "consumed", consumedAt: "2026-11-30" });

    const offered = bottlesOnOffer(temp.db, TODAY);
    expect(offered.map(({ bottle }) => [bottle.bottleId, bottle.status])).toEqual([
      [peak.bottles[1].id, "peak"],
      [hold.bottles[0].id, "hold"],
      [fresh.bottles[0].id, null],
    ]);
    expect(offered[0].bottle.wine).toEqual({
      producer: "Peak Point",
      name: "Reserve",
      vintage: 2019,
      appellation: "Bairrada",
      region: "Beiras",
      country: "Portugal",
      grapes: ["Baga"],
      colour: "red",
      style: "sparkling",
    });
    expect(offered[0].wine.bottles).toBe(2);
  });

  it("goes by a person's own dates over the researched ones", () => {
    const { wine, bottles } = stock("Own Dates", 1, [2030, 2034, 2040]);
    setOwnDates(temp.db, wine.id, { readyFrom: 2020, peak: 2026, drinkBy: 2030 });
    expect(bottlesOnOffer(temp.db, TODAY).map(({ bottle }) => [bottle.bottleId, bottle.status])).toEqual([
      [bottles[0].id, "peak"],
    ]);
  });
});

describe("suggestBottles", () => {
  it("does not ask the provider about an empty cellar", async () => {
    const { provider, asked } = scripted(() => [{ bottleId: 1, reason: "Invented." }]);
    expect(await suggestBottles(temp.db, provider, DINNER, TODAY)).toEqual([]);
    const gone = stock("All Gone", 1);
    updateBottle(temp.db, gone.bottles[0].id, { status: "consumed", consumedAt: "2026-11-30" });
    expect(await suggestBottles(temp.db, provider, DINNER, TODAY)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("prefers Peak and Drink up and leaves Hold alone unless asked (stub)", async () => {
    const hold = stock("Hold House", 1, [2030, 2034, 2040]);
    const ready = stock("Ready Row", 1, [2022, 2030, 2036]);
    const peak = stock("Peak Point", 2, [2022, 2026, 2032]);
    const drinkUp = stock("Drink Up Dell", 1, [2018, 2022, 2026]);
    const past = stock("Past Place", 1, [2015, 2018, 2022]);

    const picks = await suggestBottles(temp.db, stub, DINNER, TODAY);
    expect(picks.map((pick) => pick.wine.producer)).toEqual(["Peak Point", "Drink Up Dell", "Ready Row"]);
    expect(picks.map((pick) => pick.bottleId)).toEqual([peak.bottles[0].id, drinkUp.bottles[0].id, ready.bottles[0].id]);
    expect(picks[0]).toMatchObject({ reason: "At its peak.", wine: { id: peak.wine.id, bottles: 2, status: "peak" } });
    for (const pick of picks) expect(pick.reason).not.toBe("");
    expect(picks.map((pick) => pick.wine.id)).not.toContain(hold.wine.id);
    expect(picks.map((pick) => pick.wine.id)).not.toContain(past.wine.id);

    // Only Hold wines in the cellar: nothing unless a young wine is asked for.
    for (const { bottles } of [ready, peak, drinkUp, past]) {
      for (const bottle of bottles) updateBottle(temp.db, bottle.id, { status: "consumed", consumedAt: "2026-12-01" });
    }
    expect(await suggestBottles(temp.db, stub, DINNER, TODAY)).toEqual([]);
    const asked = await suggestBottles(temp.db, stub, { description: "Something young for a change" }, TODAY);
    expect(asked.map((pick) => pick.bottleId)).toEqual([hold.bottles[0].id]);
  });

  it("passes the occasion on, with the limit on picks", async () => {
    stock("Ready Row", 1, [2022, 2030, 2036]);
    const { provider, asked } = scripted(() => []);
    await suggestBottles(temp.db, provider, { description: "Birthday", guests: 8, menu: "Paella" }, TODAY);
    expect(asked[0].occasion).toEqual({ description: "Birthday", guests: 8, menu: "Paella", maxPicks: MAX_SUGGESTIONS });
  });

  it("never returns a consumed bottle or one that does not exist, whatever the provider answers", async () => {
    const ready = stock("Ready Row", 2, [2022, 2030, 2036]);
    const peak = stock("Peak Point", 2, [2022, 2026, 2032]);
    const gone = stock("All Gone", 1, [2022, 2026, 2032]);
    const consumedId = gone.bottles[0].id;
    updateBottle(temp.db, consumedId, { status: "consumed", consumedAt: "2026-11-30" });
    // In the cellar, but not the bottle that was offered for its wine.
    const notOffered = ready.bottles[1].id;

    const { provider, asked } = scripted(() => [
      { bottleId: consumedId, reason: "Drunk last week." },
      { bottleId: 9999, reason: "Invented." },
      { bottleId: -1, reason: "Invented." },
      { bottleId: 1.5, reason: "Invented." },
      { bottleId: notOffered, reason: "Not on offer." },
      { bottleId: peak.bottles[0].id, reason: "  Lovely with the lamb.  " },
      { bottleId: peak.bottles[0].id, reason: "Twice." },
      { bottleId: ready.bottles[0].id, reason: "" },
    ]);
    const picks = await suggestBottles(temp.db, provider, DINNER, TODAY);

    expect(asked[0].cellar.map((bottle) => bottle.bottleId)).not.toContain(consumedId);
    expect(picks.map(({ bottleId, reason }) => ({ bottleId, reason }))).toEqual([
      { bottleId: peak.bottles[0].id, reason: "Lovely with the lamb." },
      { bottleId: ready.bottles[0].id, reason: "A good match for the occasion." },
    ]);
  });

  it("leaves out a bottle opened while the provider was thinking", async () => {
    const ready = stock("Ready Row", 1, [2022, 2030, 2036]);
    const peak = stock("Peak Point", 1, [2022, 2026, 2032]);
    const { provider } = scripted((cellar) => {
      updateBottle(temp.db, peak.bottles[0].id, { status: "consumed", consumedAt: "2026-12-02" });
      return cellar.map((bottle) => ({ bottleId: bottle.bottleId, reason: "Fine." }));
    });
    const picks = await suggestBottles(temp.db, provider, DINNER, TODAY);
    expect(picks.map((pick) => pick.bottleId)).toEqual([ready.bottles[0].id]);
  });

  it("returns no more than the limit", async () => {
    for (const name of ["A", "B", "C", "D", "E"]) stock(`House ${name}`, 1, [2022, 2026, 2032]);
    const { provider } = scripted((cellar) => cellar.map((bottle) => ({ bottleId: bottle.bottleId, reason: "Fine." })));
    expect(await suggestBottles(temp.db, provider, DINNER, TODAY)).toHaveLength(MAX_SUGGESTIONS);
  });
});
