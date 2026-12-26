// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { whenResearchIdle } from "@/lib/research/queue";
import { closeDb, getDb, getWine, listBottles, listWines } from "@/lib/db";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { PATCH as patchWine } from "@/app/api/wines/[id]/route";
import { POST as addByHand } from "@/app/api/wines/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-manual-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(async () => {
  // Saving a new wine queues research in the background; let it finish first.
  await whenResearchIdle();
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const request = (method: string, url: string, body: unknown) =>
  new Request(`http://cellar.test${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const add = (body: unknown) => addByHand(request("POST", "/api/wines", body));
const patch = (id: string | number, body: unknown) =>
  patchWine(request("PATCH", `/api/wines/${id}`, body), { params: Promise.resolve({ id: String(id) }) });

// An original sample wine; not a real producer.
const tempranillo = {
  producer: "Bodegas Altamira del Río",
  name: "Viña Solana Reserva",
  vintage: 2017,
  appellation: "Rioja",
  region: "Rioja Alta",
  country: "Spain",
  grapes: ["Tempranillo", "Graciano"],
  colour: "red",
  style: "still",
};
const inCellar = (wineId: number) => listBottles(getDb(), { wineId, status: "in_cellar" }).length;

describe("POST /api/wines (add by hand)", () => {
  it("adds one bottle of a new wine when no quantity is given", async () => {
    const response = await add({ wine: tempranillo });
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toEqual({ wineId: expect.any(Number), matched: false, added: 1, found: 0, bottleIds: [expect.any(Number)], bottlesInCellar: 1 });
    expect(getWine(getDb(), result.wineId)).toMatchObject(tempranillo);
  });

  it("adds several bottles, then more of the same wine", async () => {
    const first = await (await add({ wine: tempranillo, quantity: 6 })).json();
    expect(first).toMatchObject({ matched: false, added: 6, bottlesInCellar: 6 });

    const again = await (await add({ wine: { ...tempranillo, producer: "bodegas altamira del rio" }, quantity: "2" })).json();
    expect(again).toMatchObject({ wineId: first.wineId, matched: true, added: 2, bottlesInCellar: 8 });
    expect(listWines(getDb())).toHaveLength(1);
  });

  it("tidies what was typed", async () => {
    const response = await add({
      wine: { producer: "  Bodegas Altamira del Río ", name: " Blanco ", vintage: null, grapes: ["Viura", " viura ", ""], style: "  " },
    });
    const { wineId } = await response.json();
    expect(getWine(getDb(), wineId)).toMatchObject({
      producer: "Bodegas Altamira del Río",
      name: "Blanco",
      vintage: null,
      grapes: ["Viura"],
      style: null,
      colour: null,
    });
  });

  it("names every field that needs another look, and saves nothing", async () => {
    const response = await add({
      wine: { producer: " ", name: "", vintage: 1492, colour: "purple", grapes: "Tempranillo" },
      quantity: 0,
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "Some details need another look.",
      fields: {
        producer: "Add the producer.",
        name: "Add the wine's name.",
        vintage: expect.stringMatching(/^The vintage should be a year between 1800 and \d{4}\.$/),
        colour: "Choose red, white, rosé or orange.",
        grapes: "List the grapes as text.",
      },
      quantity: "Add at least one bottle.",
    });
    expect(listWines(getDb())).toEqual([]);
  });

  it("refuses a missing vintage unless the wine is marked non-vintage", async () => {
    const { vintage: _vintage, ...withoutVintage } = tempranillo;
    void _vintage;
    const response = await add({ wine: withoutVintage });
    expect(response.status).toBe(422);
    expect((await response.json()).fields).toEqual({
      vintage: "Add the vintage as a year, or mark the wine non-vintage.",
    });
  });

  it.each([100, "lots", 2.5, null])("refuses a quantity of %j on its own", async (quantity) => {
    const response = await add({ wine: tempranillo, quantity });
    // Null means "not given": one bottle.
    if (quantity === null) return expect(response.status).toBe(201);
    expect(response.status).toBe(422);
    const result = await response.json();
    expect(result.fields).toEqual({});
    expect(result.quantity).toEqual(expect.any(String));
    expect(listWines(getDb())).toEqual([]);
  });

  it("refuses a body that is not JSON", async () => {
    expect((await add("not json")).status).toBe(400);
    expect((await add("null")).status).toBe(400);
  });

  it("is for signed-in people only", async () => {
    session.signedIn = false;
    expect((await add({ wine: tempranillo })).status).toBe(401);
    expect(listWines(getDb())).toEqual([]);
  });
});

describe("PATCH /api/wines/:id (edit)", () => {
  async function existing(quantity = 2): Promise<number> {
    return (await (await add({ wine: tempranillo, quantity })).json()).wineId;
  }

  it("replaces the wine's details", async () => {
    const id = await existing();
    const changed = { ...tempranillo, name: "Viña Solana Gran Reserva", vintage: 2015, grapes: ["Tempranillo"], style: null };

    const response = await patch(id, { wine: changed });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ wine: { id, ...changed, subRegion: null, vineyard: null }, bottlesInCellar: 2 });
    expect(getWine(getDb(), id)).toMatchObject(changed);
  });

  it("changes the quantity up and down", async () => {
    const id = await existing(2);
    expect((await (await patch(id, { bottlesInCellar: 5 })).json()).bottlesInCellar).toBe(5);
    expect(inCellar(id)).toBe(5);
    expect((await (await patch(id, { bottlesInCellar: "1" })).json()).bottlesInCellar).toBe(1);
    expect(inCellar(id)).toBe(1);
    expect((await (await patch(id, { bottlesInCellar: 0 })).json()).bottlesInCellar).toBe(0);
    expect(getWine(getDb(), id)).toMatchObject(tempranillo);
  });

  it("names the fields that need another look, and changes nothing", async () => {
    const id = await existing(2);
    const response = await patch(id, { wine: { ...tempranillo, producer: "", vintage: 20175 }, bottlesInCellar: -1 });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "Some details need another look.",
      fields: {
        producer: "Add the producer.",
        vintage: expect.stringMatching(/^The vintage should be a year between/),
      },
      quantity: "This cannot be less than 0.",
    });
    expect(getWine(getDb(), id)).toMatchObject(tempranillo);
    expect(inCellar(id)).toBe(2);
  });

  it("does not change the count when the details are wrong, or the details when the count is", async () => {
    const id = await existing(2);
    expect((await patch(id, { wine: { ...tempranillo, name: " " }, bottlesInCellar: 7 })).status).toBe(422);
    expect((await patch(id, { wine: { ...tempranillo, name: "Other" }, bottlesInCellar: 1000 })).status).toBe(422);
    expect(inCellar(id)).toBe(2);
    expect(getWine(getDb(), id)!.name).toBe(tempranillo.name);
  });

  it("refuses an edit that would make two of the same wine", async () => {
    const id = await existing();
    const other = (await (await add({ wine: { ...tempranillo, vintage: 2018 } })).json()).wineId;

    const response = await patch(other, { wine: { ...tempranillo, vintage: 2017 } });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error:
        "Bodegas Altamira del Río Viña Solana Reserva 2017 is already on the list as its own wine. Change the producer, the name or the vintage.",
      duplicateOf: id,
    });
    expect(getWine(getDb(), other)!.vintage).toBe(2018);
  });

  it.each(["0", "abc", "1.5", "-2", "99999999999999999999"])("answers 404 for the id %j", async (id) => {
    await existing();
    expect((await patch(id, { bottlesInCellar: 1 })).status).toBe(404);
  });

  it("answers 404 for a wine that is not there", async () => {
    expect((await patch(41, { wine: tempranillo })).status).toBe(404);
    expect(listWines(getDb())).toEqual([]);
  });

  it("refuses a body with nothing to change", async () => {
    const id = await existing();
    expect((await patch(id, {})).status).toBe(400);
    expect((await patch(id, "not json")).status).toBe(400);
  });

  it("is for signed-in people only", async () => {
    const id = await existing();
    session.signedIn = false;
    expect((await patch(id, { bottlesInCellar: 0 })).status).toBe(401);
    expect(inCellar(id)).toBe(2);
  });
});
