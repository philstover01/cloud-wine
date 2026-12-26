// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WineDetails } from "@/lib/ai/types";
import { SECTION_EXAMPLES } from "@/lib/cabinet/layout";
import { addCabinet, addSection, assignPlace, cabinetLayout, unplacedBottles } from "@/lib/cabinet/places";
import { type UnplacedWine, allotUnplaced, existingWords, newWords, saveWords } from "@/lib/cabinet/unplaced";
import { saveConfirmedBottle } from "@/lib/cellar/confirm";
import { addedWords } from "@/lib/cellar/added";
import { closeDb, getBottle, getDb, listBottlePlaces, listBottles, listPhotos, listResearchJobs, listWines } from "@/lib/db";
import { whenResearchIdle } from "@/lib/research/queue";
import { jpegBytes } from "../photos/fixtures";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { POST as saveBatch } from "@/app/api/bottles/batch/route";
import { POST as saveBottle } from "@/app/api/bottles/route";
import { GET as readUnplaced } from "@/app/api/cabinet/unplaced/route";
import { POST as saveWalk } from "@/app/api/cabinet/walk/route";
import { POST as addMore } from "@/app/api/wines/[id]/bottles/route";
import { POST as addByHand } from "@/app/api/wines/route";
import { GET as exportLog } from "@/app/api/log/export/route";
import { POST as uploadPhoto } from "@/app/api/photos/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;
beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-unplaced-"));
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
// The same wine as a label reader might spell it.
const SERRA_AS_READ: WineDetails = { ...SERRA, producer: "QUINTA DA SERRA ALTA", name: "Réserve" };
const LAMBERT: WineDetails = { producer: "Domaine Lambert", name: "Les Pierres", vintage: 2020, colour: "white", ...NO_PLACE };

const post = (url: string, body: unknown) =>
  new Request(`http://cellar.test${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

let size = 300;
async function upload(): Promise<string> {
  const body = new FormData();
  body.append("photo", new Blob([jpegBytes(size++)], { type: "image/jpeg" }), "label.jpg");
  return (await (await uploadPhoto(new Request("http://cellar.test/api/photos", { method: "POST", body }))).json()).id;
}

function rack() {
  const db = getDb();
  addSection(db, addCabinet(db, "Wine cabinet").id, "Left rack", SECTION_EXAMPLES[0].rows);
  const rows = cabinetLayout(db)[0].sections[0].rows;
  return { db, row: (n: number) => rows[n - 1].id };
}
const inCellar = () => listBottles(getDb(), { status: "in_cellar" });

describe("walking a bottle that is already in the cellar", () => {
  it("places that bottle and adds none", async () => {
    const { db, row } = rack();
    const { bottle, wine } = saveConfirmedBottle(db, { wine: SERRA, quantity: 1 });
    const photoId = await upload();
    const response = await saveWalk(
      post("/api/cabinet/walk", { bottles: [{ photoId, wine: SERRA_AS_READ, rowId: row(1), across: 1, depth: 2, existing: true }] }),
    );
    expect((await response.json()).bottles).toEqual([
      { bottleId: bottle.id, wineId: wine.id, matched: true, found: true, address: "Left rack, row 1, left side, second back" },
    ]);
    expect(inCellar().map((one) => one.id)).toEqual([bottle.id]);
    expect(listBottlePlaces(db)).toMatchObject([{ bottleId: bottle.id, rowId: row(1), across: 1, depth: 2 }]);
    // The photo is that bottle's now.
    expect(listPhotos(db, bottle.id).map((photo) => photo.path)).toEqual([`photos/${photoId}`]);
    // A wine already on the list is not researched again.
    expect(listResearchJobs(db)).toEqual([]);
  });

  it("gives each a different bottle, and adds new ones once those run out", async () => {
    const { db, row } = rack();
    const before = saveConfirmedBottle(db, { wine: SERRA, quantity: 2 }).bottles.map((one) => one.id);
    const bottles = [1, 2, 3].map((depth) => ({ photoId: null, wine: SERRA, rowId: row(1), across: 1, depth, existing: true }));
    const result = await (await saveWalk(post("/api/cabinet/walk", { bottles }))).json();
    expect(result.bottles.map((one: { bottleId: number }) => one.bottleId).slice(0, 2)).toEqual(before);
    expect(result.bottles.map((one: { found: boolean }) => one.found)).toEqual([true, true, false]);
    expect(inCellar()).toHaveLength(3);
  });

  it("adds a new one when told it is new, and never moves a bottle that has a place", async () => {
    const { db, row } = rack();
    const { bottle } = saveConfirmedBottle(db, { wine: SERRA, quantity: 1 });
    await saveWalk(post("/api/cabinet/walk", { bottles: [{ photoId: null, wine: SERRA, rowId: row(1), across: 1, depth: 1 }] }));
    expect(inCellar()).toHaveLength(2);
    assignPlace(db, bottle.id, row(2), { across: 1, depth: 1 });
    await saveWalk(post("/api/cabinet/walk", { bottles: [{ photoId: null, wine: SERRA, rowId: row(1), across: 1, depth: 2, existing: true }] }));
    expect(inCellar()).toHaveLength(3);
    expect(listBottlePlaces(db).find((one) => one.bottleId === bottle.id)).toMatchObject({ rowId: row(2) });
  });
});

describe("one photo for several bottles", () => {
  it("a count of 3 with 1 not placed uses that one and adds 2", async () => {
    const { db } = rack();
    const { bottle } = saveConfirmedBottle(db, { wine: SERRA, quantity: 1 });
    const photoId = await upload();
    const body = { photoId, wine: SERRA_AS_READ, quantity: 3, paid: 20, existing: true };
    const response = await saveBottle(post("/api/bottles", body));
    const result = await response.json();
    expect(result).toMatchObject({ found: 1, added: 2, matched: true, bottlesInCellar: 3 });
    expect(result.bottleIds[0]).toBe(bottle.id);
    expect(getBottle(db, bottle.id)?.paidCents).toBe(2000);
    expect(addedWords(result)).toBe("2 bottles added and 1 already here, now 3 in the cellar.");

    // A second tap on Save adds nothing more.
    const again = await (await saveBottle(post("/api/bottles", body))).json();
    expect(again).toMatchObject({ added: 0, bottlesInCellar: 3 });
    expect(inCellar()).toHaveLength(3);
  });

  it("in a batch, two photos never claim the same bottle", async () => {
    const { db } = rack();
    const { bottle, wine } = saveConfirmedBottle(db, { wine: SERRA, quantity: 1 });
    const bottles = [
      { photoId: await upload(), wine: SERRA, existing: true },
      { photoId: await upload(), wine: SERRA, existing: true },
      { photoId: await upload(), wine: LAMBERT, existing: true },
    ];
    const result = await (await saveBatch(post("/api/bottles/batch", { bottles }))).json();
    expect(result.bottles[0].bottleId).toBe(bottle.id);
    expect(result.bottles[1].bottleId).not.toBe(bottle.id);
    expect(result.wines).toMatchObject([
      { wineId: wine.id, found: 1, added: 1, bottlesInCellar: 2 },
      { found: 0, added: 1, bottlesInCellar: 1 },
    ]);
    expect(listWines(db)).toHaveLength(2);
  });
});

describe("adding by hand", () => {
  it("uses the bottles that are already here first, when told they are those, and adds the rest", async () => {
    const { db } = rack();
    const { bottle, wine } = saveConfirmedBottle(db, { wine: SERRA, quantity: 1 });
    const response = await addByHand(post("/api/wines", { wine: SERRA_AS_READ, quantity: 3, existing: true }));
    const result = await response.json();
    expect(result).toMatchObject({ wineId: wine.id, matched: true, found: 1, added: 2, bottlesInCellar: 3 });
    expect(result.bottleIds[0]).toBe(bottle.id);
    // Without being told, it adds.
    expect(await (await addByHand(post("/api/wines", { wine: SERRA }))).json()).toMatchObject({ found: 0, added: 1, bottlesInCellar: 4 });
  });

  it("\"Add more of this wine\" always adds new bottles", async () => {
    const { db } = rack();
    const { wine } = saveConfirmedBottle(db, { wine: SERRA, quantity: 1 });
    const response = await addMore(post(`/api/wines/${wine.id}/bottles`, { quantity: 2, existing: true }), { params: Promise.resolve({ id: String(wine.id) }) });
    expect(await response.json()).toMatchObject({ added: 2, bottlesInCellar: 3 });
  });
});

describe("the bottles with no place", () => {
  it("are listed by wine, and only once there is a cabinet", async () => {
    const db = getDb();
    saveConfirmedBottle(db, { wine: SERRA, quantity: 2 });
    saveConfirmedBottle(db, { wine: LAMBERT, quantity: 1 });
    expect(unplacedBottles(db)).toEqual({ hasRacks: false, wines: [] });
    const { row } = rack();
    const [first] = inCellar();
    assignPlace(db, first.id, row(1), { across: 1, depth: 1 });
    const read = await (await readUnplaced(new Request("http://cellar.test/api/cabinet/unplaced"))).json();
    expect(read.wines.map((one: UnplacedWine) => [one.wine, one.bottles.length])).toEqual([
      ["Domaine Lambert Les Pierres 2020", 1],
      ["Quinta da Serra Alta Reserve 2019", 1],
    ]);
    session.signedIn = false;
    expect((await readUnplaced(new Request("http://cellar.test/api/cabinet/unplaced"))).status).toBe(401);
  });

  it("the export says where each bottle is", async () => {
    const { db, row } = rack();
    const { bottles } = saveConfirmedBottle(db, { wine: SERRA, quantity: 2 });
    assignPlace(db, bottles[0].id, row(3), { across: 2, depth: 1 });
    const file = await (await exportLog(new Request("http://cellar.test/api/log/export?format=json"))).json();
    expect(file.bottles.map((one: { place: string | null }) => one.place)).toEqual(["Left rack, row 3, right side, front", null]);
  });
});

describe("sharing them out", () => {
  const wines: UnplacedWine[] = [
    { ...SERRA, wineId: 1, wine: "Quinta da Serra Alta Reserve 2019", bottles: [{ bottleId: 1, addedDay: "" }, { bottleId: 2, addedDay: "" }] },
  ];
  it("offers what the ones before left, and none for another vintage", () => {
    const ask = (count: number, choice: "existing" | "new" = "existing", wine: WineDetails | null = SERRA_AS_READ) => ({ wine, count, choice });
    expect(allotUnplaced(wines, [ask(1), ask(3), ask(1)])).toEqual([{ offer: 2, use: 1 }, { offer: 1, use: 1 }, { offer: 0, use: 0 }]);
    expect(allotUnplaced(wines, [ask(1, "new"), ask(1)])).toEqual([{ offer: 2, use: 0 }, { offer: 2, use: 1 }]);
    expect(allotUnplaced(wines, [ask(1, "existing", { ...SERRA, vintage: 2020 }), ask(1, "existing", null)])).toEqual([
      { offer: 0, use: 0 },
      { offer: 0, use: 0 },
    ]);
  });
  it("says so in words", () => {
    expect(existingWords(2, 1)).toBe("One of the 2 already in your cellar");
    expect(existingWords(1, 1)).toBe("The one already in your cellar");
    expect(existingWords(1, 3)).toBe("1 already in your cellar, and 2 new");
    expect(existingWords(4, 3)).toBe("3 of the 4 already in your cellar");
    expect([newWords(1), newWords(3)]).toEqual(["No, a new bottle", "No, 3 new bottles"]);
    expect([saveWords(3, 0), saveWords(3, 1), saveWords(1, 1)]).toEqual(["Add 3 bottles to the cellar", "Add 2 bottles, use 1 already here", "Use the bottle already here"]);
  });
});
