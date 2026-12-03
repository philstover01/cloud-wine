// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, listBottles, listResearch, listWines } from "@/lib/db";
import { MAX_IMPORT_CHARACTERS } from "@/lib/import/read";
import { whenResearchIdle } from "@/lib/research/queue";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { POST } from "@/app/api/import/route";

const sample = (name: string) => fs.readFileSync(path.join(__dirname, "samples", name), "utf8");

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-import-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(async () => {
  // Saving new wines queues research in the background; let it finish first.
  await whenResearchIdle();
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const post = (body: unknown) =>
  POST(
    new Request("http://cellar.test/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

describe("POST /api/import", () => {
  it("refuses someone who is not signed in", async () => {
    session.signedIn = false;
    expect((await post({ text: sample("invintory.csv"), save: true })).status).toBe(401);
    session.signedIn = true;
    expect(listWines(getDb())).toHaveLength(0);
  });

  it("looks a file over without saving anything", async () => {
    const response = await post({ text: sample("cellartracker.csv") });
    expect(response.status).toBe(200);
    const report = await response.json();
    expect(report.source).toBe("cellartracker");
    expect(report.wines).toHaveLength(5);
    expect(report.wines[0]).toEqual({
      label: "Domaine Vauclair-Morin Gevrey-Chambertin Vieilles Vignes 2018",
      quantity: 4,
      rows: [2, 8],
      listed: null,
    });
    expect(report.skipped).toHaveLength(2);
    expect(report.saved).toBeUndefined();
    expect(listWines(getDb())).toHaveLength(0);
  });

  it("saves the file, queues research for the new wines, and finds them all on the list next time", async () => {
    const first = await post({ text: sample("cellartracker.csv"), save: true });
    expect(first.status).toBe(201);
    expect((await first.json()).saved).toEqual({ newWines: 5, bottles: 14, leftAlone: 0 });
    await whenResearchIdle();
    const db = getDb();
    expect(listWines(db)).toHaveLength(5);
    expect(listBottles(db, { status: "in_cellar" })).toHaveLength(14);
    for (const wine of listWines(db)) expect(listResearch(db, wine.id)).toHaveLength(1);

    const look = await (await post({ text: sample("cellartracker.csv") })).json();
    expect(look.wines.every((wine: { listed: unknown }) => wine.listed !== null)).toBe(true);

    const second = await post({ text: sample("cellartracker.csv"), save: true });
    expect((await second.json()).saved).toEqual({ newWines: 0, bottles: 0, leftAlone: 5 });
    expect(listBottles(db, { status: "in_cellar" })).toHaveLength(14);

    const third = await post({ text: sample("cellartracker.csv"), save: true, addToListed: true });
    expect((await third.json()).saved).toEqual({ newWines: 0, bottles: 14, leftAlone: 0 });
    expect(listBottles(db, { status: "in_cellar" })).toHaveLength(28);
    expect(listWines(db)).toHaveLength(5);
  });

  it("says what is wrong with a file it cannot read", async () => {
    expect((await post("not json")).status).toBe(400);
    expect((await post({ save: true })).status).toBe(400);
    const notCellar = await post({ text: "Date,Amount\n2026-01-01,12\n", save: true });
    expect(notCellar.status).toBe(422);
    expect((await notCellar.json()).error).toMatch(/does not look like a cellar/);
    expect((await post({ text: "x".repeat(MAX_IMPORT_CHARACTERS + 1) })).status).toBe(413);
    expect(listWines(getDb())).toHaveLength(0);
  });
});
