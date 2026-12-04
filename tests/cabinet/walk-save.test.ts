// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WineDetails } from "@/lib/ai/types";
import { SECTION_EXAMPLES } from "@/lib/cabinet/layout";
import { addCabinet, addSection, assignPlace, cabinetLayout, cabinetPicture } from "@/lib/cabinet/places";
import { saveWalkBottles } from "@/lib/cabinet/walk-save";
import { addBottle, closeDb, createWine, getDb, listBottlePlaces, listBottles, listWines } from "@/lib/db";
import { whenResearchIdle } from "@/lib/research/queue";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { POST as saveWalk } from "@/app/api/cabinet/walk/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-walk-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(async () => {
  await whenResearchIdle();
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** Original sample wines. */
const NO_PLACE = { appellation: null, region: null, country: null, grapes: [], style: null };
const SERRA: WineDetails = { producer: "Quinta da Serra Alta", name: "Reserve", vintage: 2019, colour: "red", ...NO_PLACE };
const LAMBERT: WineDetails = { producer: "Domaine Lambert", name: "Les Pierres", vintage: 2020, colour: "white", ...NO_PLACE };

/** A peg rack (row 1: 2 sides by 3 deep) and a floor bin of 2. */
function setUp() {
  const db = getDb();
  const cabinet = addCabinet(db, "Wine cabinet");
  addSection(db, cabinet.id, "Left rack", SECTION_EXAMPLES[0].rows);
  addSection(db, cabinet.id, "Floor", [{ across: 1, depth: 1, bin: 2 }]);
  const [rack, floor] = cabinetLayout(db)[0].sections;
  return { db, row: (n: number) => rack.rows[n - 1].id, bin: floor.rows[0].id };
}

const at = (rowId: number, across: number | null, depth: number | null) => ({ rowId, slot: { across, depth } });

describe("saving a walk", () => {
  it("puts each bottle in the cellar and in the place it was found; a repeat is another bottle of the same wine", () => {
    const { db, row } = setUp();
    const result = saveWalkBottles(db, [
      { wine: SERRA, photoPath: "photos/2026/a.jpg", ...at(row(1), 1, 1) },
      { wine: SERRA, photoPath: null, ...at(row(1), 1, 2) },
      { wine: LAMBERT, photoPath: "photos/2026/b.jpg", ...at(row(1), 2, 1) },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.saved.map((one) => one.address)).toEqual([
      "Left rack, row 1, left side, front",
      "Left rack, row 1, left side, second back",
      "Left rack, row 1, right side, front",
    ]);
    expect(listWines(db)).toHaveLength(2);
    expect(result.saved[0].wine.id).toBe(result.saved[1].wine.id);
    expect(listBottlePlaces(db).map((one) => [one.across, one.depth])).toEqual([[1, 1], [1, 2], [2, 1]]);
  });

  it("never puts two bottles in one slot: a taken slot refuses the whole save", () => {
    const { db, row } = setUp();
    const wine = createWine(db, { producer: "Bodega Alta Vista", name: "Tinto", vintage: 2018 });
    const there = addBottle(db, { wineId: wine.id });
    expect(assignPlace(db, there.id, row(1), { across: 1, depth: 2 }).ok).toBe(true);
    const result = saveWalkBottles(db, [
      { wine: SERRA, photoPath: null, ...at(row(1), 1, 1) },
      { wine: SERRA, photoPath: null, ...at(row(1), 1, 2) },
    ]);
    expect(result).toEqual({ ok: false, reason: "taken", index: 1 });
    expect(listBottles(db)).toHaveLength(1);
    expect(listBottlePlaces(db)).toHaveLength(1);
  });

  it("refuses the same slot twice in one save", () => {
    const { db, row } = setUp();
    const result = saveWalkBottles(db, [
      { wine: SERRA, photoPath: null, ...at(row(2), 2, 3) },
      { wine: LAMBERT, photoPath: null, ...at(row(2), 2, 3) },
    ]);
    expect(result).toEqual({ ok: false, reason: "taken", index: 1 });
    expect(listBottles(db)).toHaveLength(0);
  });

  it("fills a bin to its size and no further", () => {
    const { db, bin } = setUp();
    const three = [SERRA, SERRA, SERRA].map((wine) => ({ wine, photoPath: null, ...at(bin, null, null) }));
    expect(saveWalkBottles(db, three)).toEqual({ ok: false, reason: "full", index: 2 });
    expect(saveWalkBottles(db, three.slice(0, 2)).ok).toBe(true);
    expect(cabinetPicture(db).placed).toHaveLength(2);
  });

  it("refuses a place that is not in the cabinet", () => {
    const { db, row } = setUp();
    expect(saveWalkBottles(db, [{ wine: SERRA, photoPath: null, ...at(row(20), 2, 1) }])).toEqual({
      ok: false,
      reason: "no-such-place",
      index: 0,
    });
    expect(saveWalkBottles(db, [{ wine: SERRA, photoPath: null, ...at(9999, 1, 1) }])).toMatchObject({ reason: "no-such-place" });
    expect(listBottles(db)).toHaveLength(0);
  });
});

const post = (body: unknown) =>
  new Request("http://cellar.test/api/cabinet/walk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("POST /api/cabinet/walk", () => {
  it("refuses a device that is not signed in", async () => {
    session.signedIn = false;
    expect((await saveWalk(post({ bottles: [] }))).status).toBe(401);
  });

  it("saves the bottles in their places", async () => {
    const { row } = setUp();
    const response = await saveWalk(
      post({
        bottles: [
          { photoId: null, wine: SERRA, rowId: row(3), across: 1, depth: 1 },
          { photoId: null, wine: SERRA, rowId: row(3), across: 1, depth: 2 },
        ],
      }),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.bottles.map((one: { address: string }) => one.address)).toEqual([
      "Left rack, row 3, left side, front",
      "Left rack, row 3, left side, second back",
    ]);
  });

  it("says which bottle could not go in its place", async () => {
    const { row } = setUp();
    const twice = { photoId: null, wine: SERRA, rowId: row(3), across: 1, depth: 1 };
    const response = await saveWalk(post({ bottles: [twice, twice] }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ reason: "taken", index: 1 });
  });

  it("checks the details and the places before saving", async () => {
    const { row } = setUp();
    const noPlace = await saveWalk(post({ bottles: [{ photoId: null, wine: SERRA }] }));
    expect(noPlace.status).toBe(400);
    const badWine = await saveWalk(post({ bottles: [{ photoId: null, wine: { producer: "" }, rowId: row(1), across: 1, depth: 1 }] }));
    expect(badWine.status).toBe(422);
    const missingPhoto = await saveWalk(
      post({ bottles: [{ photoId: "2026/00000000-0000-4000-8000-000000000001.jpg", wine: SERRA, rowId: row(1), across: 1, depth: 1 }] }),
    );
    expect(missingPhoto.status).toBe(404);
    expect(listBottles(getDb())).toHaveLength(0);
  });
});
