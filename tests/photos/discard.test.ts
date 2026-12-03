// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jpegBytes } from "./fixtures";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account", name: "Test", aiAccountId: null } : null),
}));

import { POST as addBottle } from "@/app/api/bottles/route";
import { DELETE, GET } from "@/app/api/photos/[year]/[name]/route";
import { POST as upload } from "@/app/api/photos/route";
import { closeDb, getDb, listBottles } from "@/lib/db";
import { deletePhoto, savePhoto } from "@/lib/photos/storage";
import { whenResearchIdle } from "@/lib/research/queue";

let dataDir: string;
const previous = { dataDir: process.env.DATA_DIR, provider: process.env.AI_PROVIDER };

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-discard-"));
  process.env.DATA_DIR = dataDir;
  process.env.AI_PROVIDER = "stub";
  session.signedIn = true;
});
afterEach(async () => {
  await whenResearchIdle();
  closeDb();
  for (const [name, value] of [["DATA_DIR", previous.dataDir], ["AI_PROVIDER", previous.provider]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function uploaded(): Promise<string> {
  const body = new FormData();
  body.append("photo", new Blob([jpegBytes(400)], { type: "image/jpeg" }), "label.jpg");
  const response = await upload(new Request("http://cellar.test/api/photos", { method: "POST", body }));
  return (await response.json()).id;
}

const call = (handler: typeof DELETE, method: string, id: string) => {
  const [year, name] = id.split("/");
  return handler(new Request(`http://cellar.test/api/photos/${id}`, { method }), {
    params: Promise.resolve({ year, name }),
  });
};
const discard = (id: string) => call(DELETE, "DELETE", id);
const fileOf = (id: string) => path.join(dataDir, "photos", id);

describe("deletePhoto", () => {
  it("removes the file and says whether there was one", async () => {
    const stored = await savePhoto(jpegBytes(200), { dataDir });
    expect(fs.existsSync(fileOf(stored.id))).toBe(true);

    expect(await deletePhoto(stored.id, { dataDir })).toBe(true);
    expect(fs.existsSync(fileOf(stored.id))).toBe(false);
    expect(await deletePhoto(stored.id, { dataDir })).toBe(false);
  });

  it("never touches a path it did not issue", async () => {
    const outside = path.join(dataDir, "cellar.txt");
    fs.writeFileSync(outside, "keep me");
    for (const id of ["../cellar.txt", "2026/../../cellar.txt", "cellar.txt", "2026/label.jpg", ""]) {
      expect(await deletePhoto(id, { dataDir })).toBe(false);
    }
    expect(fs.readFileSync(outside, "utf8")).toBe("keep me");
  });
});

describe("DELETE /api/photos/:year/:name", () => {
  it("removes a cancelled photo from DATA_DIR/photos", async () => {
    const id = await uploaded();
    expect(fs.existsSync(fileOf(id))).toBe(true);

    const response = await discard(id);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ removed: true });
    expect(fs.existsSync(fileOf(id))).toBe(false);
    expect(fs.readdirSync(path.join(dataDir, "photos"), { recursive: true }).filter((f) => String(f).includes("."))).toEqual([]);
    expect((await call(GET as typeof DELETE, "GET", id)).status).toBe(404);
  });

  it("leaves other photos alone", async () => {
    const [mine, other] = [await uploaded(), await uploaded()];
    await discard(mine);
    expect(fs.existsSync(fileOf(other))).toBe(true);
  });

  it("answers the same way when asked twice", async () => {
    const id = await uploaded();
    await discard(id);
    const again = await discard(id);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ removed: false });
  });

  it("refuses to remove a photo that belongs to a bottle", async () => {
    const id = await uploaded();
    const saved = await addBottle(
      new Request("http://cellar.test/api/bottles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: id, wine: { producer: "Tenuta Collefiore", name: "Riserva", vintage: 2019 } }),
      }),
    );
    expect(saved.status).toBe(201);
    expect(listBottles(getDb())).toHaveLength(1);

    const response = await discard(id);

    expect(response.status).toBe(409);
    expect(fs.existsSync(fileOf(id))).toBe(true);
  });

  it("refuses anyone who is not signed in, and removes nothing", async () => {
    const id = await uploaded();
    session.signedIn = false;
    const response = await discard(id);
    expect(response.status).toBe(401);
    expect(fs.existsSync(fileOf(id))).toBe(true);
  });

  it("answers 404 to an address that is not a photo", async () => {
    const response = await call(DELETE, "DELETE", "2026/..%2F..%2Fcellar.db");
    expect(response.status).toBe(404);
  });
});
