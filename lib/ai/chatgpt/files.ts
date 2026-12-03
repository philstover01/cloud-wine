/**
 * Small private files under DATA_DIR: owner-only, written atomically.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** The file's text, or null when it does not exist. */
export async function readPrivateFile(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function privateDir(file: string): Promise<void> {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
}

/** Write to a temporary file with mode 0600, then rename over the target. */
export async function writePrivateFile(file: string, text: string): Promise<void> {
  await privateDir(file);
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await fs.writeFile(temporary, text, { mode: 0o600, flag: "wx" });
    await fs.chmod(temporary, 0o600);
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

/**
 * Create the file only if it does not exist yet. Returns false when it was
 * already there, so two starts at once cannot both believe they created it.
 */
export async function createPrivateFile(file: string, text: string): Promise<boolean> {
  await privateDir(file);
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  await fs.writeFile(temporary, text, { mode: 0o600, flag: "wx" });
  try {
    // link() fails if the target exists, which rename() would not.
    await fs.link(temporary, file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

export async function removePrivateFile(file: string): Promise<void> {
  await fs.rm(file, { force: true });
}

export async function listPrivateFiles(dir: string, suffix: string): Promise<string[]> {
  try {
    const names = await fs.readdir(dir);
    return names.filter((name) => name.endsWith(suffix)).sort().map((name) => path.join(dir, name));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}
