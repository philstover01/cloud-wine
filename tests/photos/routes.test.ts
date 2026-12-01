// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PHOTO_BYTES } from "@/lib/photos/limits";
import { jpegBytes, textBytes } from "./fixtures";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { GET } from "@/app/api/photos/[year]/[name]/route";
import { POST } from "@/app/api/photos/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-routes-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(() => {
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function uploadRequest(bytes: Uint8Array<ArrayBuffer> | null, init: { headers?: Record<string, string> } = {}) {
  const body = new FormData();
  if (bytes) body.append("photo", new Blob([bytes], { type: "image/jpeg" }), "label.jpg");
  else body.append("note", "no file here");
  return new Request("http://cellar.test/api/photos", { method: "POST", body, headers: init.headers });
}

function fetchPhoto(id: string) {
  const [year, name] = id.split("/");
  return GET(new Request(`http://cellar.test/api/photos/${id}`), { params: Promise.resolve({ year, name }) });
}

const storedFiles = () =>
  fs.existsSync(path.join(dataDir, "photos"))
    ? fs.readdirSync(path.join(dataDir, "photos"), { recursive: true }).filter((f) => String(f).includes("."))
    : [];

describe("POST /api/photos", () => {
  it("stores the photo under DATA_DIR/photos and says where it is", async () => {
    const response = await POST(uploadRequest(jpegBytes(500)));
    expect(response.status).toBe(201);

    const result = await response.json();
    expect(result.id).toMatch(/^\d{4}\/[0-9a-f-]{36}\.jpg$/);
    expect(result.path).toBe(`photos/${result.id}`);
    expect(result.url).toBe(`/api/photos/${result.id}`);
    expect(result.bytes).toBe(500);
    expect(fs.statSync(path.join(dataDir, result.path)).size).toBe(500);
  });

  it("refuses a photo over the size cap", async () => {
    const response = await POST(uploadRequest(jpegBytes(MAX_PHOTO_BYTES + 1)));
    expect(response.status).toBe(413);
    expect(storedFiles()).toEqual([]);
  });

  it("refuses an oversized body from its declared length, before reading it", async () => {
    const request = uploadRequest(jpegBytes(), { headers: { "content-length": String(MAX_PHOTO_BYTES * 2) } });
    const formData = vi.spyOn(request, "formData");
    const response = await POST(request);
    expect(response.status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
  });

  it("refuses a file that is not a photo, whatever it claims to be", async () => {
    const response = await POST(uploadRequest(textBytes() as Uint8Array<ArrayBuffer>));
    expect(response.status).toBe(415);
    expect(storedFiles()).toEqual([]);
  });

  it("asks for a photo when none is sent", async () => {
    expect((await POST(uploadRequest(null))).status).toBe(400);
    const notAForm = new Request("http://cellar.test/api/photos", {
      method: "POST",
      body: "{}",
      headers: { "content-type": "application/json" },
    });
    expect((await POST(notAForm)).status).toBe(400);
  });

  it("stores nothing when nobody is signed in", async () => {
    session.signedIn = false;
    const response = await POST(uploadRequest(jpegBytes()));
    expect(response.status).toBe(401);
    expect(storedFiles()).toEqual([]);
  });
});

describe("GET /api/photos/<year>/<name>", () => {
  async function upload() {
    const bytes = jpegBytes(300);
    const { id } = await (await POST(uploadRequest(bytes))).json();
    return { id: id as string, bytes };
  }

  it("serves the photo back to a signed-in person, privately cached", async () => {
    const { id, bytes } = await upload();
    const response = await fetchPhoto(id);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toMatch(/^private/);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from(bytes));
  });

  it("does not serve the photo when nobody is signed in", async () => {
    const { id } = await upload();
    session.signedIn = false;
    const response = await fetchPhoto(id);

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toMatch(/json/);
    expect((await response.arrayBuffer()).byteLength).toBeLessThan(200);
  });

  it("answers 404 for a photo that does not exist or an id it never issued", async () => {
    expect((await fetchPhoto("2026/123e4567-e89b-12d3-a456-426614174000.jpg")).status).toBe(404);
    fs.writeFileSync(path.join(dataDir, "cloud-wine.sqlite"), "secret");
    const response = await GET(new Request("http://cellar.test/api/photos/x"), {
      params: Promise.resolve({ year: "..", name: "cloud-wine.sqlite" }),
    });
    expect(response.status).toBe(404);
  });
});
