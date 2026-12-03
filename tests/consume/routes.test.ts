// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayKey } from "@/lib/cellar/consumed-details";
import { addBottle, closeDb, createWine, getBottle, getDb, listBottles } from "@/lib/db";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { PATCH as patchBottle } from "@/app/api/bottles/[id]/route";
import { POST as consumeRoute } from "@/app/api/wines/[id]/consume/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-consume-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(() => {
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const params = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const consume = (wineId: string | number) =>
  consumeRoute(new Request(`http://cellar.test/api/wines/${wineId}/consume`, { method: "POST" }), params(wineId));
const patch = (bottleId: string | number, body: unknown) =>
  patchBottle(
    new Request(`http://cellar.test/api/bottles/${bottleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    params(bottleId),
  );

/** An original sample wine with two bottles; not a real producer. */
function twoBottles() {
  const db = getDb();
  const wine = createWine(db, { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021 });
  const first = addBottle(db, { wineId: wine.id, addedAt: "2026-11-01T12:00:00.000Z" });
  const second = addBottle(db, { wineId: wine.id, addedAt: "2026-11-02T12:00:00.000Z" });
  return { wineId: wine.id, first: first.id, second: second.id };
}
const inCellar = (wineId: number) => listBottles(getDb(), { wineId, status: "in_cellar" }).length;

describe("POST /api/wines/:id/consume", () => {
  it("marks one bottle as drunk today and gives the count left", async () => {
    const { wineId, first } = twoBottles();
    const response = await consume(wineId);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toEqual({
      bottle: { id: first, wineId, consumedAt: expect.any(String), drunkOn: dayKey(new Date()), rating: null, note: null },
      bottlesInCellar: 1,
    });
    expect(Math.abs(Date.now() - new Date(result.bottle.consumedAt).getTime())).toBeLessThan(60_000);
    expect(getBottle(getDb(), first)).toMatchObject({ status: "consumed" });
  });

  it("answers 409 when no bottle is left, and 404 for a wine that is not on the list", async () => {
    const { wineId } = twoBottles();
    await consume(wineId);
    await consume(wineId);
    const none = await consume(wineId);
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({ error: "There are no bottles of this wine in the cellar." });
    for (const id of ["999", "abc", "0"]) expect((await consume(id)).status).toBe(404);
  });

  it("refuses when nobody is signed in", async () => {
    const { wineId } = twoBottles();
    session.signedIn = false;
    expect((await consume(wineId)).status).toBe(401);
    expect(inCellar(wineId)).toBe(2);
  });
});

describe("PATCH /api/bottles/:id", () => {
  it("undoes: the bottle goes back and the count with it", async () => {
    const { wineId, first } = twoBottles();
    await consume(wineId);
    await patch(first, { rating: 4 });

    const response = await patch(first, { consumed: false });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ bottle: { id: first, wineId, inCellar: true }, bottlesInCellar: 2 });
    expect(getBottle(getDb(), first)).toMatchObject({ status: "in_cellar", consumedAt: null, rating: null, note: null });
    // A second tap on Undo is not a mistake.
    expect((await patch(first, { consumed: false })).status).toBe(200);
    expect(inCellar(wineId)).toBe(2);
  });

  it("saves the day, the rating and the note of a drunk bottle", async () => {
    const { wineId, first } = twoBottles();
    await consume(wineId);
    const response = await patch(first, { drunkOn: "2026-11-20", rating: 4, note: " Good with the lamb. " });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      bottle: { id: first, drunkOn: "2026-11-20", rating: 4, note: "Good with the lamb." },
      bottlesInCellar: 1,
    });
    expect(getBottle(getDb(), first)).toMatchObject({ status: "consumed", rating: 4, note: "Good with the lamb." });
  });

  it("names what needs another look and saves nothing", async () => {
    const { wineId, first } = twoBottles();
    await consume(wineId);
    const response = await patch(first, { drunkOn: "2999-01-01", rating: 7, note: "Fine." });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "Some details need another look.",
      fields: { drunkOn: "That day has not come yet.", rating: "Give a rating from 1 to 5." },
    });
    expect(getBottle(getDb(), first)).toMatchObject({ rating: null, note: null });
  });

  it("refuses a bottle still in the cellar, a bottle that is not there, and a body that says nothing", async () => {
    const { wineId, first, second } = twoBottles();
    await consume(wineId);
    expect((await patch(second, { rating: 4 })).status).toBe(409);
    for (const id of ["999", "abc", "0"]) {
      expect((await patch(id, { rating: 4 })).status).toBe(404);
      expect((await patch(id, { consumed: false })).status).toBe(404);
    }
    expect((await patch(first, {})).status).toBe(400);
    expect((await patch(first, "not json")).status).toBe(400);
    expect((await patch(first, [1])).status).toBe(400);
    // Marking as drunk goes through the wine, so the oldest bottle is taken.
    expect((await patch(second, { consumed: true })).status).toBe(400);
    expect(inCellar(wineId)).toBe(1);
  });

  it("refuses when nobody is signed in", async () => {
    const { wineId, first } = twoBottles();
    await consume(wineId);
    session.signedIn = false;
    expect((await patch(first, { consumed: false })).status).toBe(401);
    expect((await patch(first, { rating: 5 })).status).toBe(401);
    expect(inCellar(wineId)).toBe(1);
  });
});
