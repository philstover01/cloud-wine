// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProvider } from "@/lib/ai";
import { createStubProvider } from "@/lib/ai/stub";
import { addCabinet, addSection, cabinetLayout } from "@/lib/cabinet/places";
import { closeDb, deleteBottle, getDb, listBottlePlaces, listBottles, listPhotos, listWines } from "@/lib/db";
import { whenResearchIdle } from "@/lib/research/queue";
import { jpegBytes } from "../photos/fixtures";

// Sign-in is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account", name: "Test", aiAccountId: null } : null),
}));

// The stub provider, watched, so the tests can count label reads and research runs.
const ai = vi.hoisted(() => ({ provider: null as AiProvider | null }));
vi.mock("@/lib/ai", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ai")>();
  return { ...original, getAiProvider: () => ai.provider ?? original.getAiProvider({}) };
});

import { POST as saveBatch } from "@/app/api/bottles/batch/route";
import { POST as placeBottles } from "@/app/api/bottles/places/route";
import { POST as saveBottle } from "@/app/api/bottles/route";
import { POST as readLabel } from "@/app/api/labels/read/route";
import { DELETE as discardPhoto } from "@/app/api/photos/[year]/[name]/route";
import { POST as uploadPhoto } from "@/app/api/photos/route";
import { POST as addMore } from "@/app/api/wines/[id]/bottles/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;
let reads: ReturnType<typeof vi.fn>;
let researched: ReturnType<typeof vi.fn>;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-several-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
  const stub = createStubProvider();
  reads = vi.fn((image: Parameters<AiProvider["readLabel"]>[0]) => stub.readLabel(image));
  researched = vi.fn((wine: Parameters<AiProvider["researchWine"]>[0]) => stub.researchWine(wine));
  ai.provider = { name: "stub", readLabel: reads, researchWine: researched, recommend: (c, o) => stub.recommend(c, o) } as AiProvider;
});
afterEach(async () => {
  await whenResearchIdle();
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const json = (url: string, body: unknown) =>
  new Request(`http://cellar.test${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

async function upload(size = 300): Promise<string> {
  const body = new FormData();
  body.append("photo", new Blob([jpegBytes(size)], { type: "image/jpeg" }), "label.jpg");
  return (await (await uploadPhoto(new Request("http://cellar.test/api/photos", { method: "POST", body }))).json()).id;
}

const discard = (id: string) => {
  const [year, name] = id.split("/");
  return discardPhoto(new Request(`http://cellar.test/api/photos/${id}`, { method: "DELETE" }), { params: Promise.resolve({ year, name }) });
};
const more = (id: number | string, body: unknown) =>
  addMore(json(`/api/wines/${id}/bottles`, body), { params: Promise.resolve({ id: String(id) }) });

// Original sample wines, not real producers.
const fontclaire = { producer: "Domaine de Fontclaire", name: "Les Galets", vintage: 2020, colour: "red" };
const serrano = { producer: "Bodega Alto Serrano", name: "Reserva", vintage: 2018, colour: "red" };

describe("several bottles from one photo", () => {
  it("a count of 3 makes three bottles, one photo, one label read and one research job", async () => {
    const photoId = await upload();
    const read = await readLabel(json("/api/labels/read", { photoId }));
    const { details } = await read.json();

    const response = await saveBottle(json("/api/bottles", { photoId, wine: details, quantity: 3 }));
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toMatchObject({ matched: false, added: 3, bottlesInCellar: 3 });
    expect(result.bottleIds).toHaveLength(3);

    const db = getDb();
    expect(listWines(db)).toHaveLength(1);
    const bottles = listBottles(db);
    expect(bottles.map((b) => b.id)).toEqual(result.bottleIds);
    // Every bottle shares the one file.
    expect(bottles.flatMap((b) => listPhotos(db, b.id).map((p) => p.path))).toEqual(Array(3).fill(`photos/${photoId}`));
    expect(fs.readdirSync(path.join(dataDir, "photos", photoId.split("/")[0]))).toHaveLength(1);

    await whenResearchIdle();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(researched).toHaveBeenCalledTimes(1);
  });

  it("answers a second save of the same photo with the bottles it already made", async () => {
    const photoId = await upload();
    const first = await (await saveBottle(json("/api/bottles", { photoId, wine: fontclaire, quantity: 3 }))).json();
    const again = await saveBottle(json("/api/bottles", { photoId, wine: fontclaire, quantity: 3 }));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ bottleIds: first.bottleIds, added: 0, matched: false, bottlesInCellar: 3 });
    expect(listBottles(getDb())).toHaveLength(3);
  });

  it("adds to a wine already on the list and gives the new total, with no research again", async () => {
    await saveBottle(json("/api/bottles", { photoId: await upload(300), wine: fontclaire, quantity: 2 }));
    await whenResearchIdle();
    const result = await (await saveBottle(json("/api/bottles", { photoId: await upload(320), wine: fontclaire, quantity: 3 }))).json();
    expect(result).toMatchObject({ matched: true, added: 3, bottlesInCellar: 5 });
    await whenResearchIdle();
    expect(researched).toHaveBeenCalledTimes(1);
  });

  it("refuses a count that is not 1 to 99, and saves nothing", async () => {
    for (const quantity of [0, 100, "two", 1.5]) {
      const response = await saveBottle(json("/api/bottles", { photoId: await upload(), wine: fontclaire, quantity }));
      expect(response.status).toBe(422);
      expect(typeof (await response.json()).quantity).toBe("string");
    }
    expect(listBottles(getDb())).toHaveLength(0);
  });

  it("takes a count for each photo in Add several in a row", async () => {
    const [a, b] = [await upload(300), await upload(340)];
    const response = await saveBatch(
      json("/api/bottles/batch", { bottles: [{ photoId: a, wine: fontclaire, quantity: 3 }, { photoId: b, wine: serrano }] }),
    );
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result.bottles.map((one: { bottleIds: number[] }) => one.bottleIds.length)).toEqual([3, 1]);
    expect(result.wines.map((one: { added: number; bottlesInCellar: number }) => [one.added, one.bottlesInCellar])).toEqual([
      [3, 3],
      [1, 1],
    ]);
    await whenResearchIdle();
    expect(researched).toHaveBeenCalledTimes(2);

    const bad = await saveBatch(json("/api/bottles/batch", { bottles: [{ photoId: await upload(360), wine: serrano, quantity: 0 }] }));
    expect(bad.status).toBe(422);
    expect((await bad.json()).quantities).toEqual({ 0: "Add at least one bottle." });
  });

  it("keeps the photo until its last bottle is gone", async () => {
    const photoId = await upload();
    const { bottleIds } = await (await saveBottle(json("/api/bottles", { photoId, wine: fontclaire, quantity: 3 }))).json();
    const file = path.join(dataDir, "photos", photoId);

    expect((await discard(photoId)).status).toBe(409);
    // Removing one of the bottles leaves the photo with the others.
    deleteBottle(getDb(), bottleIds[0]);
    expect(listPhotos(getDb(), bottleIds[1]).map((p) => p.path)).toEqual([`photos/${photoId}`]);
    expect((await discard(photoId)).status).toBe(409);
    deleteBottle(getDb(), bottleIds[1]);
    expect((await discard(photoId)).status).toBe(409);
    expect(fs.existsSync(file)).toBe(true);

    deleteBottle(getDb(), bottleIds[2]);
    expect((await discard(photoId)).status).toBe(200);
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe("POST /api/wines/:id/bottles (add more of this wine)", () => {
  it("adds bottles with no photo and says how many are in the cellar now", async () => {
    const { wineId } = await (await saveBottle(json("/api/bottles", { photoId: await upload(), wine: fontclaire, quantity: 2 }))).json();
    await whenResearchIdle();
    const response = await more(wineId, { quantity: 3 });
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toMatchObject({ wineId, added: 3, bottlesInCellar: 5 });
    expect(result.bottleIds.every((id: number) => listPhotos(getDb(), id).length === 0)).toBe(true);
    await whenResearchIdle();
    expect(researched).toHaveBeenCalledTimes(1);
  });

  it("refuses a bad count, an unknown wine and anyone not signed in", async () => {
    const { wineId } = await (await saveBottle(json("/api/bottles", { photoId: await upload(), wine: fontclaire }))).json();
    expect((await more(wineId, { quantity: 0 })).status).toBe(422);
    expect((await more(wineId, {})).status).toBe(422);
    expect((await more(999, { quantity: 1 })).status).toBe(404);
    session.signedIn = false;
    expect((await more(wineId, { quantity: 1 })).status).toBe(401);
    expect(listBottles(getDb())).toHaveLength(1);
  });
});

describe("POST /api/bottles/places (consecutive places)", () => {
  function setUp() {
    const db = getDb();
    const cabinet = addCabinet(db, "Cabinet");
    addSection(db, cabinet.id, "Middle rack", [
      { across: 2, depth: 3, bin: null },
      { across: 1, depth: 3, bin: null },
    ]);
    const rows = cabinetLayout(db)[0].sections[0].rows;
    return { peg: rows[0].id, short: rows[1].id };
  }
  const place = (body: unknown) => placeBottles(json("/api/bottles/places", body));

  it("puts the bottles in order from the place chosen, across a side", async () => {
    const { peg } = setUp();
    const { bottleIds } = await (await saveBottle(json("/api/bottles", { photoId: await upload(), wine: fontclaire, quantity: 4 }))).json();
    const response = await place({ bottleIds, rowId: peg, across: 1, depth: 1 });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.stopped).toBeNull();
    expect(result.placed.map((one: { address: string }) => one.address)).toEqual([
      "Middle rack, row 1, left side, front",
      "Middle rack, row 1, left side, second back",
      "Middle rack, row 1, left side, third back",
      "Middle rack, row 1, right side, front",
    ]);
    expect(listBottlePlaces(getDb())).toHaveLength(4);
  });

  it("stops at the end of the row and leaves the rest with no place", async () => {
    const { short } = setUp();
    const { bottleIds } = await (await saveBottle(json("/api/bottles", { photoId: await upload(), wine: fontclaire, quantity: 3 }))).json();
    const result = await (await place({ bottleIds, rowId: short, across: 1, depth: 2 })).json();
    expect(result).toMatchObject({ stopped: "row-end", rowNumber: 2 });
    expect(result.placed.map((one: { bottleId: number }) => one.bottleId)).toEqual(bottleIds.slice(0, 2));
    expect(listBottlePlaces(getDb()).map((one) => one.bottleId).sort()).toEqual(bottleIds.slice(0, 2).sort());
  });

  it("stops at a taken place, and refuses when the first place is taken", async () => {
    const { peg } = setUp();
    const first = await (await saveBottle(json("/api/bottles", { photoId: await upload(300), wine: serrano }))).json();
    await place({ bottleIds: first.bottleIds, rowId: peg, across: 1, depth: 2 });
    const { bottleIds } = await (await saveBottle(json("/api/bottles", { photoId: await upload(320), wine: fontclaire, quantity: 2 }))).json();

    const short = await (await place({ bottleIds, rowId: peg, across: 1, depth: 1 })).json();
    expect(short).toMatchObject({ stopped: "taken", rowNumber: 1 });
    expect(short.placed).toHaveLength(1);

    const refused = await place({ bottleIds, rowId: peg, across: 1, depth: 2 });
    expect(refused.status).toBe(409);
  });

  it("refuses a list that is not bottles, and anyone not signed in", async () => {
    const { peg } = setUp();
    expect((await place({ bottleIds: [], rowId: peg, across: 1, depth: 1 })).status).toBe(400);
    expect((await place({ bottleIds: [1, 1], rowId: peg, across: 1, depth: 1 })).status).toBe(400);
    expect((await place({ bottleIds: [404], rowId: peg, across: 1, depth: 1 })).status).toBe(404);
    session.signedIn = false;
    expect((await place({ bottleIds: [1], rowId: peg, across: 1, depth: 1 })).status).toBe(401);
  });
});
