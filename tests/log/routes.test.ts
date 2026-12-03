// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addBottle, closeDb, createWine, getDb, updateBottle } from "@/lib/db";
import { parseCsvExport, parseJsonExport } from "@/lib/log/export";
import { logEntries } from "@/lib/log/read";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { GET as exportRoute } from "@/app/api/log/export/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-log-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(() => {
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const get = (query = "") => exportRoute(new Request(`http://cellar.test/api/log/export${query}`));

/** Original sample data; not real producers. */
function fill() {
  const db = getDb();
  const red = createWine(db, { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021, region: "Washington", country: "United States", grapes: ["Syrah"], colour: "red" });
  const white = createWine(db, { producer: "Clos des Alouettes", name: "Blanc, Côte Ouest", colour: "white" });
  const drunk = addBottle(db, { wineId: red.id, addedAt: "2026-11-01T12:00:00.000Z" });
  addBottle(db, { wineId: red.id, addedAt: "2026-11-01T12:00:00.000Z" });
  addBottle(db, { wineId: white.id, addedAt: "2026-11-05T12:00:00.000Z" });
  updateBottle(db, drunk.id, { status: "consumed", consumedAt: "2026-11-20T20:00:00.000Z", rating: 5, note: "Friday night,\nno regrets." });
  return logEntries(db);
}

describe("GET /api/log/export", () => {
  it("gives the whole log as a CSV file by default, and it reads back as what is in the database", async () => {
    const log = fill();
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toMatch(/^attachment; filename="cloud-wine-log-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    // The bytes start with a UTF-8 byte order mark, so spreadsheet apps read the accents.
    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);

    const parsed = parseCsvExport(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes));
    expect(parsed).toEqual({ ok: true, entries: log });
    expect(log).toHaveLength(3);
  });

  it("gives the same log as JSON when asked", async () => {
    const log = fill();
    const response = await get("?format=json");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toMatch(/^attachment; filename="cloud-wine-log-\d{4}-\d{2}-\d{2}\.json"$/);
    const text = await response.text();
    expect(parseJsonExport(text)).toEqual({ ok: true, entries: log });
    expect(JSON.parse(text).bottles[0]).toMatchObject({ status: "consumed", rating: 5, note: "Friday night,\nno regrets." });
  });

  it("gives a file with only the heading line for an empty log", async () => {
    const csv = await (await get("?format=csv")).text();
    expect(parseCsvExport(csv)).toEqual({ ok: true, entries: [] });
    expect(parseJsonExport(await (await get("?format=json")).text())).toEqual({ ok: true, entries: [] });
  });

  it("refuses a format it does not know", async () => {
    const response = await get("?format=xlsx");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "The log can be exported as csv or json." });
  });

  it("is only for people who are signed in", async () => {
    fill();
    session.signedIn = false;
    for (const query of ["", "?format=json"]) {
      const response = await get(query);
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain("Hollow Oak");
    }
  });
});
