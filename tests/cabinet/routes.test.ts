// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addBottle, closeDb, createWine, getDb, listBottlePlaces, updateBottle } from "@/lib/db";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { DELETE as freePlace, PUT as putPlace } from "@/app/api/bottles/[id]/place/route";
import { DELETE as removeCabinet, PATCH as renameCabinet } from "@/app/api/cabinet/[id]/route";
import { POST as addSection } from "@/app/api/cabinet/[id]/sections/route";
import { GET as readCabinet, POST as addCabinet } from "@/app/api/cabinet/route";
import { DELETE as removeSection, PUT as changeSection } from "@/app/api/cabinet/sections/[id]/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-cabinet-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(() => {
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const request = (method: string, url: string, body?: unknown) =>
  new Request(`http://cellar.test${url}`, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
const params = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });

const PEG = [...Array.from({ length: 19 }, () => ({ across: 2, depth: 3 })), { across: 1, depth: 3 }, { across: 1, depth: 3 }];

async function setUp() {
  const cabinet = await (await addCabinet(request("POST", "/api/cabinet", { name: "Wine cabinet" }))).json();
  const response = await addSection(request("POST", `/api/cabinet/${cabinet.cabinet.id}/sections`, { name: "Left rack", rows: PEG }), params(cabinet.cabinet.id));
  expect(response.status).toBe(201);
  const picture = await (await readCabinet(request("GET", "/api/cabinet"))).json();
  const wine = createWine(getDb(), { producer: "Quinta da Serra Alta", name: "Reserve", vintage: 2019 });
  const bottles = [addBottle(getDb(), { wineId: wine.id }).id, addBottle(getDb(), { wineId: wine.id }).id];
  return { cabinetId: cabinet.cabinet.id as number, section: picture.cabinets[0].sections[0], bottles };
}

describe("the cabinet routes", () => {
  it("refuse a device that is not signed in", async () => {
    session.signedIn = false;
    expect((await readCabinet(request("GET", "/api/cabinet"))).status).toBe(401);
    expect((await addCabinet(request("POST", "/api/cabinet", { name: "Wine cabinet" }))).status).toBe(401);
    expect((await putPlace(request("PUT", "/api/bottles/1/place", { rowId: 1, across: 1, depth: 1 }), params(1))).status).toBe(401);
    expect((await freePlace(request("DELETE", "/api/bottles/1/place"), params(1))).status).toBe(401);
    expect((await removeSection(request("DELETE", "/api/cabinet/sections/1"), params(1))).status).toBe(401);
  });

  it("set up a cabinet with a rack of 120 bottles", async () => {
    const { section } = await setUp();
    expect(section.name).toBe("Left rack");
    expect(section.rows).toHaveLength(21);
    expect(section.rows[20]).toMatchObject({ number: 21, across: 1, depth: 3, bin: null });
  });

  it("check names and rows", async () => {
    const empty = await addCabinet(request("POST", "/api/cabinet", { name: "  " }));
    expect(empty.status).toBe(422);
    const cabinet = await (await addCabinet(request("POST", "/api/cabinet", { name: "Wine cabinet" }))).json();
    const bad = await addSection(request("POST", `/api/cabinet/${cabinet.cabinet.id}/sections`, { name: "Rack", rows: [{ across: 0, depth: 1 }] }), params(cabinet.cabinet.id));
    expect(bad.status).toBe(422);
    const missing = await addSection(request("POST", "/api/cabinet/999/sections", { name: "Rack", rows: [{ across: 1, depth: 1 }] }), params(999));
    expect(missing.status).toBe(404);
    const renamed = await renameCabinet(request("PATCH", `/api/cabinet/${cabinet.cabinet.id}`, { name: "Garage" }), params(cabinet.cabinet.id));
    expect(await renamed.json()).toEqual({ cabinet: { id: cabinet.cabinet.id, name: "Garage" } });
  });

  it("put a bottle in a place, refuse a taken slot, and free it", async () => {
    const { section, bottles } = await setUp();
    const row7 = section.rows[6].id;
    const placed = await putPlace(request("PUT", `/api/bottles/${bottles[0]}/place`, { rowId: row7, across: 1, depth: 2 }), params(bottles[0]));
    expect(placed.status).toBe(200);
    expect((await placed.json()).place.address).toBe("Left rack, row 7, left side, second back");

    const taken = await putPlace(request("PUT", `/api/bottles/${bottles[1]}/place`, { rowId: row7, across: 1, depth: 2 }), params(bottles[1]));
    expect(taken.status).toBe(409);
    expect((await taken.json()).error).toMatch(/another bottle/i);

    const nowhere = await putPlace(request("PUT", `/api/bottles/${bottles[1]}/place`, { rowId: row7, across: 3, depth: 1 }), params(bottles[1]));
    expect(nowhere.status).toBe(422);

    expect((await freePlace(request("DELETE", `/api/bottles/${bottles[0]}/place`), params(bottles[0]))).status).toBe(200);
    expect(listBottlePlaces(getDb())).toEqual([]);
    expect((await freePlace(request("DELETE", "/api/bottles/999/place"), params(999))).status).toBe(404);
  });

  it("refuse a place for a bottle that has been opened", async () => {
    const { section, bottles } = await setUp();
    updateBottle(getDb(), bottles[0], { status: "consumed", consumedAt: "2026-12-01T12:00:00.000Z" });
    const response = await putPlace(request("PUT", `/api/bottles/${bottles[0]}/place`, { rowId: section.rows[0].id, across: 1, depth: 1 }), params(bottles[0]));
    expect(response.status).toBe(409);
  });

  it("refuse to change or remove a rack under a bottle until asked again", async () => {
    const { cabinetId, section, bottles } = await setUp();
    await putPlace(request("PUT", `/api/bottles/${bottles[0]}/place`, { rowId: section.rows[20].id, across: 1, depth: 1 }), params(bottles[0]));

    const shorter = await changeSection(request("PUT", `/api/cabinet/sections/${section.id}`, { name: "Left rack", rows: PEG.slice(0, 10) }), params(section.id));
    expect(shorter.status).toBe(409);
    expect((await shorter.json()).error).toBe("1 bottle sits in places this change would take away. Move it first.");

    const first = await removeSection(request("DELETE", `/api/cabinet/sections/${section.id}`), params(section.id));
    expect(first.status).toBe(409);
    const again = await removeSection(request("DELETE", `/api/cabinet/sections/${section.id}?confirm=1`), params(section.id));
    expect(await again.json()).toEqual({ removed: true, unplaced: 1 });

    expect((await removeCabinet(request("DELETE", `/api/cabinet/${cabinetId}`), params(cabinetId))).status).toBe(200);
  });
});
