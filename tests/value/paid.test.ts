// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveConfirmedBottle } from "@/lib/cellar/confirm";
import { addBottlesByHand } from "@/lib/cellar/manual";
import { addBottle, addResearch, closeDb, createWine, getBottle, getDb, listBottles, updateBottle } from "@/lib/db";
import { logToCsv, logToJson, parseCsvExport, parseJsonExport } from "@/lib/log/export";
import { logEntries } from "@/lib/log/read";
import { whenResearchIdle } from "@/lib/research/queue";
import { readCellarValue } from "@/lib/value/read";
import { winePage } from "@/lib/wines/page";
import { entry } from "../log/sample";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { PUT as putPaid } from "@/app/api/wines/[id]/paid/route";
import { POST as addByHand } from "@/app/api/wines/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;
beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-value-"));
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

// Original sample wines; none is a real producer.
const sample = { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021, country: "Australia", colour: "red" as const };
const SHOP = { title: "Sample shop listing", url: "https://example.com/cloud-wine-test/shop" };

const json = (url: string, method: string, body: unknown) =>
  new Request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const params = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });
const paid = (wineId: number | string, body: unknown) => putPaid(json(`http://cellar.test/api/wines/${wineId}/paid`, "PUT", body), params(wineId));

describe("what was paid, when adding", () => {
  it("is kept on each bottle added from a label or by hand", () => {
    const db = getDb();
    const one = saveConfirmedBottle(db, { wine: { ...sample, appellation: null, region: null, grapes: [], style: null }, paidCents: 2450 });
    expect(getBottle(db, one.bottle.id)?.paidCents).toBe(2450);
    const more = addBottlesByHand(db, { wine: { ...sample, vintage: 2019, appellation: null, region: null, grapes: [], style: null }, quantity: 2, paidCents: 1800 });
    expect(more.bottleIds.map((id) => getBottle(db, id)?.paidCents)).toEqual([1800, 1800]);
    const none = addBottlesByHand(db, { wine: { ...sample, vintage: 2018, appellation: null, region: null, grapes: [], style: null }, quantity: 1 });
    expect(getBottle(db, none.bottleIds[0])?.paidCents).toBeNull();
  });

  it("is taken by POST /api/wines in dollars, and a price that is not one is refused", async () => {
    const ok = await addByHand(json("http://cellar.test/api/wines", "POST", { wine: sample, quantity: 2, paid: 24.5 }));
    expect(ok.status).toBe(201);
    const { bottleIds } = await ok.json();
    expect(bottleIds.map((id: number) => getBottle(getDb(), id)?.paidCents)).toEqual([2450, 2450]);

    const bad = await addByHand(json("http://cellar.test/api/wines", "POST", { wine: { ...sample, vintage: 2010 }, paid: "a lot" }));
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({ paid: expect.any(String) });
  });
});

describe("PUT /api/wines/:id/paid", () => {
  function wineWith(bottles: number) {
    const db = getDb();
    const wine = createWine(db, sample);
    const ids = Array.from({ length: bottles }, () => addBottle(db, { wineId: wine.id }).id);
    return { wineId: wine.id, ids };
  }

  it("notes it for every bottle in the cellar, and not for one already opened", async () => {
    const { wineId, ids } = wineWith(3);
    updateBottle(getDb(), ids[0], { status: "consumed", consumedAt: "2026-12-01T12:00:00.000Z" });
    const response = await paid(wineId, { paid: "32" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ bottles: [{ id: ids[1], paidCents: 3200 }, { id: ids[2], paidCents: 3200 }] });
    expect(listBottles(getDb(), { wineId }).map((bottle) => bottle.paidCents)).toEqual([null, 3200, 3200]);
  });

  it("notes it for one bottle, opened or not, and clears it with null", async () => {
    const { wineId, ids } = wineWith(2);
    expect((await paid(wineId, { paid: 19.99, bottleId: ids[1] })).status).toBe(200);
    expect(listBottles(getDb(), { wineId }).map((bottle) => bottle.paidCents)).toEqual([null, 1999]);
    expect((await paid(wineId, { paid: null, bottleId: ids[1] })).status).toBe(200);
    expect(getBottle(getDb(), ids[1])?.paidCents).toBeNull();
  });

  it("refuses what it cannot do", async () => {
    const { wineId, ids } = wineWith(1);
    const other = wineWith(1);
    expect((await paid(wineId, { paid: "-3" })).status).toBe(422);
    expect((await paid(wineId, {})).status).toBe(400);
    expect((await paid(wineId, { paid: 10, bottleId: other.ids[0] })).status).toBe(404);
    expect((await paid(wineId, { paid: 10, bottleId: "1" })).status).toBe(404);
    expect((await paid(999, { paid: 10 })).status).toBe(404);
    updateBottle(getDb(), ids[0], { status: "consumed", consumedAt: "2026-12-01T12:00:00.000Z" });
    expect((await paid(wineId, { paid: 10 })).status).toBe(409);
    session.signedIn = false;
    expect((await paid(other.wineId, { paid: 10 })).status).toBe(401);
    expect(getBottle(getDb(), other.ids[0])?.paidCents).toBeNull();
  });

  it("shows on the wine page and in the cellar's value", async () => {
    const { wineId } = wineWith(2);
    await paid(wineId, { paid: 30 });
    expect(winePage(getDb(), wineId)?.bottles.map((bottle) => bottle.paidCents)).toEqual([3000, 3000]);
    expect(readCellarValue(getDb()).paid).toEqual({ cents: 6000, bottles: 2 });
  });
});

describe("the export", () => {
  it("holds what was paid and the wine's estimate, and reads them back", () => {
    const db = getDb();
    const wine = createWine(db, sample);
    const priced = addBottle(db, { wineId: wine.id, paidCents: 2450 });
    const unpriced = addBottle(db, { wineId: wine.id });
    addResearch(db, { wineId: wine.id, rung: 2, confidence: "medium", reason: "A sample reason.", price: { low: 40, high: 55, confidence: "medium", sources: [SHOP], asOf: null } });

    const entries = logEntries(db);
    expect(entries.find((e) => e.bottleId === priced.id)).toMatchObject({ paidCents: 2450, estimate: { low: 40, high: 55 } });
    expect(entries.find((e) => e.bottleId === unpriced.id)?.paidCents).toBeUndefined();

    const csv = logToCsv(entries);
    expect(csv.split("\r\n")[1].endsWith(",24.50,40,55,")).toBe(true);
    expect(parseCsvExport(csv)).toEqual({ ok: true, entries });
    expect(parseJsonExport(logToJson(entries))).toEqual({ ok: true, entries });
    expect(JSON.parse(logToJson(entries)).bottles[0]).toMatchObject({ paid: 24.5, estimate_low: 40, estimate_high: 55 });
  });

  it("still reads a file made before these columns, and refuses a paid amount that is not a price", () => {
    const log = [entry({ bottleId: 1, paidCents: 1200 })];
    const csv = logToCsv(log);
    const [heading, line] = csv.split("\r\n");
    const older = `${heading.replace(",paid,estimate_low,estimate_high", "")}\r\n${line.replace(",12.00,,", "")}\r\n`;
    expect(parseCsvExport(older)).toEqual({ ok: true, entries: [entry({ bottleId: 1 })] });
    expect(parseCsvExport(csv.replace(",12.00,", ",twelve,"))).toMatchObject({ ok: false, error: "Line 2 has a paid amount that is not a price." });

    const file = JSON.parse(logToJson(log));
    delete file.bottles[0].paid;
    delete file.bottles[0].estimate_low;
    delete file.bottles[0].estimate_high;
    expect(parseJsonExport(JSON.stringify(file))).toEqual({ ok: true, entries: [entry({ bottleId: 1 })] });
    file.bottles[0].estimate_low = 10;
    expect(parseJsonExport(JSON.stringify(file))).toMatchObject({ ok: false });
  });
});
