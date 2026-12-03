import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getDataDir } from "@/lib/db";
import { PRIVATE_DIR_MODE, PRIVATE_FILE_MODE } from "@/lib/private-files";
import { MAX_PHOTO_BYTES } from "./limits";

export const PHOTO_TYPES = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;
export type PhotoExtension = keyof typeof PHOTO_TYPES;

export type StoredPhoto = {
  /** "2026/3f0c….jpg". Safe to put in a URL: /api/photos/<id>. */
  id: string;
  /** Relative to DATA_DIR, the value for `photos.path`: "photos/2026/3f0c….jpg". */
  path: string;
  contentType: string;
  bytes: number;
};

export class PhotoError extends Error {
  constructor(
    readonly code: "empty" | "too-large" | "not-an-image",
    message: string,
  ) {
    super(message);
    this.name = "PhotoError";
  }
}

/** Works out the image type from the file's first bytes, not its name or claimed type. */
export function sniffPhotoType(bytes: Uint8Array): PhotoExtension | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return null;
}

const ID_PATTERN = /^(\d{4})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|png|webp)$/;

/** True for ids this module issued. Anything else never reaches the file system. */
export function isPhotoId(id: string): boolean {
  return ID_PATTERN.test(id);
}

export type SavePhotoOptions = {
  dataDir?: string;
  now?: Date;
};

/** Validates a label photo and writes it under DATA_DIR/photos/<year>/. */
export async function savePhoto(bytes: Uint8Array, options: SavePhotoOptions = {}): Promise<StoredPhoto> {
  if (bytes.length === 0) throw new PhotoError("empty", "The photo was empty.");
  if (bytes.length > MAX_PHOTO_BYTES) throw new PhotoError("too-large", "That photo is too large.");
  const extension = sniffPhotoType(bytes);
  if (!extension) throw new PhotoError("not-an-image", "That file is not a JPEG, PNG or WebP photo.");

  const year = String((options.now ?? new Date()).getUTCFullYear());
  const id = `${year}/${randomUUID()}.${extension}`;
  const relative = path.posix.join("photos", id);
  const file = path.join(options.dataDir ?? getDataDir(), "photos", year, path.basename(id));
  await fs.mkdir(path.dirname(file), { recursive: true, mode: PRIVATE_DIR_MODE });
  await fs.writeFile(file, bytes, { flag: "wx", mode: PRIVATE_FILE_MODE });

  return { id, path: relative, contentType: PHOTO_TYPES[extension], bytes: bytes.length };
}

/** Reads a stored photo back, or null if the id is not ours or the file is gone. */
export async function readPhoto(
  id: string,
  options: Pick<SavePhotoOptions, "dataDir"> = {},
): Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string } | null> {
  const match = ID_PATTERN.exec(id);
  if (!match) return null;
  const [, year, name, extension] = match;
  const file = path.join(options.dataDir ?? getDataDir(), "photos", year, `${name}.${extension}`);
  try {
    const buffer = await fs.readFile(file);
    return { bytes: new Uint8Array(buffer), contentType: PHOTO_TYPES[extension as PhotoExtension] };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Removes a stored photo, for one that was taken and then not wanted. True when
 * a file was removed; false if the id is not ours or the file is already gone.
 */
export async function deletePhoto(
  id: string,
  options: Pick<SavePhotoOptions, "dataDir"> = {},
): Promise<boolean> {
  const match = ID_PATTERN.exec(id);
  if (!match) return false;
  const [, year, name, extension] = match;
  const file = path.join(options.dataDir ?? getDataDir(), "photos", year, `${name}.${extension}`);
  try {
    await fs.unlink(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
