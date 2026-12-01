// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fitWithin, MAX_PHOTO_BYTES, MAX_PHOTO_EDGE } from "@/lib/photos/limits";
import { isPhotoId, PhotoError, readPhoto, savePhoto, sniffPhotoType } from "@/lib/photos/storage";
import { jpegBytes, pngBytes, textBytes, webpBytes } from "./fixtures";

let dataDir: string;
beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-photos-"));
});
afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("fitWithin", () => {
  it("shrinks the longest edge to the cap and keeps the shape", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: MAX_PHOTO_EDGE, height: 1200 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: MAX_PHOTO_EDGE });
  });

  it("never scales a small photo up", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1600, 1600)).toEqual({ width: 1600, height: 1600 });
  });

  it("keeps a very thin photo at least one pixel wide", () => {
    expect(fitWithin(10000, 2)).toEqual({ width: 1600, height: 1 });
  });
});

describe("sniffPhotoType", () => {
  it("recognises JPEG, PNG and WebP by their first bytes", () => {
    expect(sniffPhotoType(jpegBytes())).toBe("jpg");
    expect(sniffPhotoType(pngBytes())).toBe("png");
    expect(sniffPhotoType(webpBytes())).toBe("webp");
  });

  it("refuses anything else", () => {
    expect(sniffPhotoType(textBytes())).toBeNull();
    expect(sniffPhotoType(new Uint8Array())).toBeNull();
  });
});

describe("savePhoto and readPhoto", () => {
  it("writes under DATA_DIR/photos/<year>/ and reads the same bytes back", async () => {
    const bytes = jpegBytes(200);
    const stored = await savePhoto(bytes, { dataDir, now: new Date("2026-12-01T12:00:00Z") });

    expect(stored.id).toMatch(/^2026\/[0-9a-f-]{36}\.jpg$/);
    expect(stored.path).toBe(`photos/${stored.id}`);
    expect(stored.contentType).toBe("image/jpeg");
    expect(stored.bytes).toBe(200);
    expect(fs.readFileSync(path.join(dataDir, stored.path))).toEqual(Buffer.from(bytes));

    const read = await readPhoto(stored.id, { dataDir });
    expect(read?.contentType).toBe("image/jpeg");
    expect(Buffer.from(read!.bytes)).toEqual(Buffer.from(bytes));
  });

  it("gives every photo its own name", async () => {
    const a = await savePhoto(jpegBytes(), { dataDir });
    const b = await savePhoto(jpegBytes(), { dataDir });
    expect(a.id).not.toBe(b.id);
  });

  it("names the file by what it is, not what it was called", async () => {
    const stored = await savePhoto(pngBytes(), { dataDir });
    expect(stored.id).toMatch(/\.png$/);
    expect(stored.contentType).toBe("image/png");
  });

  it("refuses empty, oversized and non-image uploads without writing anything", async () => {
    await expect(savePhoto(new Uint8Array(), { dataDir })).rejects.toMatchObject({ code: "empty" });
    await expect(savePhoto(jpegBytes(MAX_PHOTO_BYTES + 1), { dataDir })).rejects.toMatchObject({
      code: "too-large",
    });
    await expect(savePhoto(textBytes(), { dataDir })).rejects.toBeInstanceOf(PhotoError);
    expect(fs.existsSync(path.join(dataDir, "photos"))).toBe(false);
  });

  it("accepts a photo exactly at the cap", async () => {
    const stored = await savePhoto(jpegBytes(MAX_PHOTO_BYTES), { dataDir });
    expect(stored.bytes).toBe(MAX_PHOTO_BYTES);
  });

  it("only reads ids it issued", async () => {
    fs.writeFileSync(path.join(dataDir, "cloud-wine.sqlite"), "secret");
    for (const id of [
      "../cloud-wine.sqlite",
      "2026/../../cloud-wine.sqlite",
      "2026/..%2F..%2Fcloud-wine.sqlite",
      "2026/not-a-uuid.jpg",
      "2026/123e4567-e89b-12d3-a456-426614174000.svg",
      "",
    ]) {
      expect(isPhotoId(id)).toBe(false);
      expect(await readPhoto(id, { dataDir })).toBeNull();
    }
  });

  it("returns null for a well-formed id with no file", async () => {
    expect(await readPhoto("2026/123e4567-e89b-12d3-a456-426614174000.jpg", { dataDir })).toBeNull();
  });
});
