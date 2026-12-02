// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStubProvider } from "@/lib/ai/stub";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";
import { MAX_RAPID_ADD } from "@/lib/cellar/limits";
import { whenResearchIdle } from "@/lib/research/queue";
import { closeDb, getDb, listBottles, listPhotos, listWines } from "@/lib/db";
import { jpegBytes } from "../photos/fixtures";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { POST as saveBatch } from "@/app/api/bottles/batch/route";
import { POST as readLabel } from "@/app/api/labels/read/route";
import { POST as uploadPhoto } from "@/app/api/photos/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;
const previousProvider = process.env.AI_PROVIDER;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-batch-"));
  process.env.DATA_DIR = dataDir;
  process.env.AI_PROVIDER = "stub";
  session.signedIn = true;
});
afterEach(async () => {
  // Saving a new wine queues research in the background; let it finish first.
  await whenResearchIdle();
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  if (previousProvider === undefined) delete process.env.AI_PROVIDER;
  else process.env.AI_PROVIDER = previousProvider;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const json = (url: string, body: unknown) =>
  new Request(`http://cellar.test${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

/**
 * Stand-in label photos. The stub reads any photo as one of its sample wines,
 * chosen by the bytes, so this looks for JPEG-shaped bytes it reads as the wine
 * asked for. `skip` asks for a different photo of the same wine.
 */
async function photoOf(fixtureId: string, skip = 0): Promise<Uint8Array> {
  const wanted = STUB_FIXTURES.find((f) => f.id === fixtureId)!.label;
  const stub = createStubProvider();
  for (let n = 0; n < 5000; n++) {
    const bytes = jpegBytes(300);
    bytes.set([n & 0xff, n >> 8], 100);
    const read = await stub.readLabel({ data: bytes, mediaType: "image/jpeg" });
    if (read.producer === wanted.producer && read.vintage === wanted.vintage && skip-- === 0) return bytes;
  }
  throw new Error(`No stand-in photo found for ${fixtureId}`);
}

async function upload(bytes: Uint8Array): Promise<string> {
  const body = new FormData();
  body.append("photo", new Blob([bytes as BlobPart], { type: "image/jpeg" }), "label.jpg");
  const response = await uploadPhoto(new Request("http://cellar.test/api/photos", { method: "POST", body }));
  return (await response.json()).id;
}

/** Photograph and read: what rapid add has in hand before the batch is confirmed. */
async function shoot(fixtureId: string, skip = 0) {
  const photoId = await upload(await photoOf(fixtureId, skip));
  const { details } = await (await readLabel(json("/api/labels/read", { photoId }))).json();
  return { photoId, wine: details };
}

const FIVE = [
  ["vennaro-barolo-2016", 0],
  ["trois-merles-gevrey-2019", 0],
  ["vennaro-barolo-2016", 1],
  [STUB_FIXTURES[7].id, 0],
  [STUB_FIXTURES[2].id, 0],
] as const;

const shootFive = async () => {
  const shots = [];
  for (const [id, skip] of FIVE) shots.push(await shoot(id, skip));
  return shots;
};

const MISSING_PHOTO = "2026/00000000-0000-4000-8000-000000000000.jpg";

describe("rapid add on the stub provider", () => {
  it("five photos, read and confirmed as a batch: four wines, the Barolo with two bottles", async () => {
    const shots = await shootFive();
    expect(new Set(shots.map((shot) => shot.photoId)).size).toBe(5);
    // Reading saves nothing.
    expect(listWines(getDb())).toHaveLength(0);

    const response = await saveBatch(json("/api/bottles/batch", { bottles: shots }));
    expect(response.status).toBe(201);
    const result = await response.json();

    const wines = listWines(getDb()).sort((a, b) => a.id - b.id);
    expect(wines.map((wine) => wine.producer)).toEqual([
      "Castello Vennaro",
      "Domaine des Trois Merles",
      STUB_FIXTURES[7].label.producer,
      STUB_FIXTURES[2].label.producer,
    ]);
    expect(wines.map((wine) => listBottles(getDb(), { wineId: wine.id, status: "in_cellar" }).length)).toEqual([
      2, 1, 1, 1,
    ]);
    expect(listBottles(getDb())).toHaveLength(5);

    // The answer lists each bottle in the order sent, and one line per wine.
    expect(result.bottles.map((b: { photoId: string }) => b.photoId)).toEqual(shots.map((shot) => shot.photoId));
    expect(result.bottles[2].wineId).toBe(result.bottles[0].wineId);
    expect(result.wines).toHaveLength(4);
    expect(result.wines[0]).toMatchObject({ producer: "Castello Vennaro", vintage: 2016, added: 2, bottlesInCellar: 2 });
    expect(result.wines[2]).toMatchObject({ vintage: null, added: 1, bottlesInCellar: 1 });
    // Each bottle keeps its own photo.
    for (const bottle of result.bottles) {
      expect(listPhotos(getDb(), bottle.bottleId).map((p) => p.path)).toEqual([`photos/${bottle.photoId}`]);
    }
  });

  it("saves what the person corrected, not what was read", async () => {
    const shots = await shootFive();
    shots[2].wine = { ...shots[2].wine, vintage: 2017 };

    await saveBatch(json("/api/bottles/batch", { bottles: shots }));
    expect(listWines(getDb()).filter((wine) => wine.producer === "Castello Vennaro").map((w) => w.vintage)).toEqual([
      2016, 2017,
    ]);
  });

  it("names the bottles and fields that need another look, and saves none of the batch", async () => {
    const shots = await shootFive();
    shots[1].wine = { ...shots[1].wine, producer: " " };
    shots[3].wine = { ...shots[3].wine, vintage: 1492 };

    const response = await saveBatch(json("/api/bottles/batch", { bottles: shots }));
    expect(response.status).toBe(422);
    const { fields } = await response.json();
    expect(Object.keys(fields)).toEqual(["1", "3"]);
    expect(Object.keys(fields[1])).toEqual(["producer"]);
    expect(Object.keys(fields[3])).toEqual(["vintage"]);
    expect(listWines(getDb())).toHaveLength(0);
    expect(listBottles(getDb())).toHaveLength(0);
  });

  it("answers a repeated send without adding more bottles", async () => {
    const shots = await shootFive();
    await saveBatch(json("/api/bottles/batch", { bottles: shots }));
    const again = await saveBatch(json("/api/bottles/batch", { bottles: shots }));

    expect(again.status).toBe(200);
    expect((await again.json()).wines[0]).toMatchObject({ added: 0, bottlesInCellar: 2 });
    expect(listBottles(getDb())).toHaveLength(5);
  });
});

describe("POST /api/bottles/batch", () => {
  const wine = { producer: "Castello Vennaro", name: "Rocche Alte", vintage: 2016 };

  it("is for signed-in people only", async () => {
    const photoId = await upload(jpegBytes(300));
    session.signedIn = false;
    expect((await saveBatch(json("/api/bottles/batch", { bottles: [{ photoId, wine }] }))).status).toBe(401);
    session.signedIn = true;
    expect(listWines(getDb())).toHaveLength(0);
  });

  it("refuses a body that is not a list of bottles, an empty list, and too many at once", async () => {
    expect((await saveBatch(json("/api/bottles/batch", "not json"))).status).toBe(400);
    expect((await saveBatch(json("/api/bottles/batch", { bottles: "five" }))).status).toBe(400);
    expect((await saveBatch(json("/api/bottles/batch", { bottles: [] }))).status).toBe(400);
    const tooMany = Array.from({ length: MAX_RAPID_ADD + 1 }, () => ({ photoId: MISSING_PHOTO, wine }));
    const response = await saveBatch(json("/api/bottles/batch", { bottles: tooMany }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain(String(MAX_RAPID_ADD));
  });

  it("refuses a missing or foreign photo id, the same photo twice, and a photo that is gone", async () => {
    const photoId = await upload(jpegBytes(300));
    const send = (bottles: unknown[]) => saveBatch(json("/api/bottles/batch", { bottles }));

    expect((await send([{ photoId, wine }, { wine }])).status).toBe(400);
    expect((await send([{ photoId, wine }, null])).status).toBe(400);
    expect((await send([{ photoId: "../../etc/passwd", wine }])).status).toBe(400);
    expect((await send([{ photoId, wine }, { photoId, wine }])).status).toBe(400);

    const gone = await send([{ photoId, wine }, { photoId: MISSING_PHOTO, wine }]);
    expect(gone.status).toBe(404);
    expect((await gone.json()).index).toBe(1);
    expect(listBottles(getDb())).toHaveLength(0);
  });
});
