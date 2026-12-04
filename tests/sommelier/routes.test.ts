// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiConfigurationError, type AiProvider, AiRateLimitError, AiResponseError } from "@/lib/ai";
import { createStubProvider } from "@/lib/ai/stub";
import { addBottle, addResearch, closeDb, createWine, getDb, listBottles, updateBottle } from "@/lib/db";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

// The stub provider unless a test swaps in one that fails or misbehaves.
const ai = vi.hoisted(() => ({ provider: null as AiProvider | null }));
vi.mock("@/lib/ai", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ai")>();
  return { ...original, getAiProvider: () => ai.provider ?? original.getAiProvider({}) };
});

import { POST as recommend } from "@/app/api/recommend/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-recommend-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
  ai.provider = null;
});
afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const ask = (body: unknown) =>
  recommend(
    new Request("http://cellar.test/api/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const YEAR = new Date().getFullYear();

/** Original sample data: a red at its peak (two bottles), a white to drink up, a red to hold, and a bottle already drunk. */
function fill() {
  const db = getDb();
  const add = (producer: string, colour: "red" | "white", window: [number, number, number], bottles = 1) => {
    const wine = createWine(db, { producer, name: "Estate", vintage: YEAR - 6, colour, country: "Chile" });
    const [readyFrom, peak, drinkBy] = window;
    addResearch(db, { wineId: wine.id, readyFrom, peak, drinkBy, rung: 3, confidence: "low", reason: "Sample." });
    return { wine, bottles: Array.from({ length: bottles }, () => addBottle(db, { wineId: wine.id })) };
  };
  const peak = add("Cerro Alto", "red", [YEAR - 3, YEAR, YEAR + 6], 2);
  const drinkUp = add("Vina Marea", "white", [YEAR - 5, YEAR - 3, YEAR]);
  const hold = add("Campo Lejano", "red", [YEAR + 4, YEAR + 8, YEAR + 15]);
  const gone = add("Casa Vacia", "red", [YEAR - 3, YEAR, YEAR + 6]);
  updateBottle(db, gone.bottles[0].id, { status: "consumed", consumedAt: `${YEAR}-01-05` });
  return { peak, drinkUp, hold, gone };
}

describe("POST /api/recommend", () => {
  it("turns away someone who is not signed in", async () => {
    session.signedIn = false;
    const response = await ask({ description: "Dinner" });
    expect(response.status).toBe(401);
  });

  it("names what is wrong with the occasion and asks nobody", async () => {
    const recommendSpy = vi.fn();
    ai.provider = { ...createStubProvider(), recommend: recommendSpy };
    fill();
    for (const body of ["not json", {}, { description: " " }]) {
      const response = await ask(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "Some details need another look.",
        fields: { description: "Say what the occasion is." },
      });
    }
    const response = await ask({ description: "Dinner", guests: 400 });
    expect(response.status).toBe(400);
    expect((await response.json()).fields).toEqual({ guests: "A whole number from 1 to 99, or leave it empty." });
    expect(recommendSpy).not.toHaveBeenCalled();
  });

  it("answers with nothing for an empty cellar", async () => {
    const response = await ask({ description: "Dinner" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ picks: [] });
  });

  it("suggests bottles from the cellar with a reason each, Peak and Drink up first, Hold left alone", async () => {
    const { peak, drinkUp, hold, gone } = fill();
    const response = await ask({ description: "Sunday lunch", guests: 6, menu: "Roast lamb" });
    expect(response.status).toBe(200);
    const { picks } = await response.json();
    expect(picks).toHaveLength(2);
    expect(picks[0]).toMatchObject({
      bottleId: peak.bottles[0].id,
      reason: "At its peak, and a red suits the food.",
      wine: { id: peak.wine.id, producer: "Cerro Alto", bottles: 2, status: "peak" },
    });
    expect(picks[1]).toMatchObject({ bottleId: drinkUp.bottles[0].id, reason: "Should be opened soon.", wine: { status: "drink_up" } });
    const wines = picks.map((pick: { wine: { id: number } }) => pick.wine.id);
    expect(wines).not.toContain(hold.wine.id);
    expect(wines).not.toContain(gone.wine.id);

    const young = await (await ask({ description: "Happy to open something young" })).json();
    expect(young.picks.map((pick: { wine: { id: number } }) => pick.wine.id)).toContain(hold.wine.id);
  });

  it("never includes consumed or non-existent bottles, and saves nothing", async () => {
    const { peak, gone } = fill();
    const before = listBottles(getDb());
    ai.provider = {
      ...createStubProvider(),
      recommend: async () => ({
        picks: [
          { bottleId: gone.bottles[0].id, reason: "Already drunk." },
          { bottleId: 424242, reason: "Invented." },
          { bottleId: peak.bottles[0].id, reason: "Real." },
        ],
      }),
    };
    const { picks } = await (await ask({ description: "Dinner" })).json();
    expect(picks.map((pick: { bottleId: number }) => pick.bottleId)).toEqual([peak.bottles[0].id]);
    const inCellar = new Set(listBottles(getDb(), { status: "in_cellar" }).map((bottle) => bottle.id));
    for (const pick of picks) expect(inCellar.has(pick.bottleId)).toBe(true);
    expect(listBottles(getDb())).toEqual(before);
  });

  it("answers in plain words when the provider fails", async () => {
    fill();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = (error: Error): AiProvider => ({
      ...createStubProvider(),
      recommend: async () => {
        throw error;
      },
    });
    const cases: [Error, number, string][] = [
      [new AiConfigurationError("no key"), 503, "Suggestions are not set up on this server."],
      [new AiRateLimitError("slow down", 30), 429, "Suggestions are busy right now. Try again in a minute."],
      [new AiResponseError("nonsense"), 502, "We could not come up with suggestions. Try again."],
    ];
    for (const [error, status, message] of cases) {
      ai.provider = failing(error);
      const response = await ask({ description: "Dinner" });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: message });
    }
    expect(logged).toHaveBeenCalledTimes(3);
  });
});
