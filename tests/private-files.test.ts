// @vitest-environment node
import { chmod, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import { savePhoto } from "@/lib/photos/storage";
import { makeDataDirPrivateSync } from "@/lib/private-files";
import { backupDataDir } from "../scripts/backup-data.mjs";

// The cellar, its photos, the sign-ins and every backup are for the account
// that runs Cloud Wine and nobody else on the computer (CW-64).
// Windows has no Unix permissions to check.
const unix = process.platform !== "win32";

const mode = async (target: string) => (await stat(target)).mode & 0o777;
const migrationsDir = path.resolve(__dirname, "../drizzle");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

/** Every folder and file under `dir`, with its permissions. */
async function walk(dir: string): Promise<{ target: string; folder: boolean; mode: number }[]> {
  const found = [{ target: dir, folder: true, mode: await mode(dir) }];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(target)));
    else if (entry.isFile()) found.push({ target, folder: false, mode: await mode(target) });
  }
  return found;
}

async function expectOwnerOnly(dir: string) {
  const open = (await walk(dir)).filter((item) => item.mode !== (item.folder ? 0o700 : 0o600));
  expect(open.map((item) => `${path.relative(dir, item.target) || "."} ${item.mode.toString(8)}`)).toEqual([]);
}

let work: string;
let savedUmask: number;

beforeEach(async () => {
  work = await mkdtemp(path.join(tmpdir(), "cloud-wine-private-"));
  // The usual umask leaves new files readable by everyone unless the app asks otherwise.
  savedUmask = process.umask(0o022);
});

afterEach(async () => {
  process.umask(savedUmask);
  await rm(work, { recursive: true, force: true });
});

describe.runIf(unix)("the data folder is for its owner only", () => {
  it("creates the folder, the database and a label photo closed to other accounts", async () => {
    const dataDir = path.join(work, "data");
    const opened = openDatabase({ dataDir, migrationsDir });
    try {
      await savePhoto(JPEG, { dataDir });
      // While open, SQLite keeps -wal and -shm files beside the database.
      expect((await readdir(dataDir)).some((name) => name.endsWith("-wal"))).toBe(true);
      expect((await readdir(path.join(dataDir, "photos"))).length).toBe(1);
      await expectOwnerOnly(dataDir);
    } finally {
      opened.close();
    }
    await expectOwnerOnly(dataDir);
  });

  it("closes an older, open install the next time the database is opened", async () => {
    const dataDir = path.join(work, "data");
    openDatabase({ dataDir, migrationsDir }).close();
    await mkdir(path.join(dataDir, "photos", "2026"), { recursive: true });
    await mkdir(path.join(dataDir, "credentials"), { recursive: true });
    await writeFile(path.join(dataDir, "photos", "2026", "label.jpg"), "photo");
    await writeFile(path.join(dataDir, "credentials", "member.json"), "{}");
    for (const item of await walk(dataDir)) await chmod(item.target, item.folder ? 0o755 : 0o644);

    openDatabase({ dataDir, migrationsDir }).close();

    await expectOwnerOnly(dataDir);
  });

  it("leaves alone what it did not put there, and never follows a link", async () => {
    const dataDir = path.join(work, "data");
    const outside = path.join(work, "outside.txt");
    await mkdir(path.join(dataDir, "photos"), { recursive: true });
    await mkdir(path.join(dataDir, "my-notes"));
    await writeFile(path.join(dataDir, "my-notes", "list.txt"), "notes");
    await writeFile(outside, "elsewhere");
    await symlink(outside, path.join(dataDir, "photos", "link"));

    makeDataDirPrivateSync(dataDir, path.join(dataDir, "cloud-wine.sqlite"));

    expect(await mode(dataDir)).toBe(0o700);
    expect(await mode(path.join(dataDir, "my-notes", "list.txt"))).toBe(0o644);
    expect(await mode(outside)).toBe(0o644);
  });
});

describe.runIf(unix)("backups are for their owner only", () => {
  it("makes the backup folder and every copy closed, even from open originals", async () => {
    const dataDir = path.join(work, "data");
    const backupDir = path.join(work, "backups");
    await mkdir(path.join(dataDir, "photos", "2026"), { recursive: true });
    await mkdir(path.join(dataDir, "credentials"));
    await writeFile(path.join(dataDir, "cloud-wine.sqlite"), "database");
    await writeFile(path.join(dataDir, "photos", "2026", "label.jpg"), "photo");
    await writeFile(path.join(dataDir, "credentials", "member.json"), "{}");
    for (const item of await walk(dataDir)) await chmod(item.target, item.folder ? 0o755 : 0o644);

    const result = await backupDataDir({ dataDir, backupDir, sqliteBackup: async () => false });

    expect(result.files).toBe(3);
    await expectOwnerOnly(backupDir);
  });

  it("closes a database snapshot written by sqlite3 too", async () => {
    const dataDir = path.join(work, "data");
    const backupDir = path.join(work, "backups");
    await mkdir(dataDir);
    await writeFile(path.join(dataDir, "cloud-wine.sqlite"), "database");
    const snapshot = async (_from: string, to: string) => {
      await writeFile(to, "snapshot", { mode: 0o644 });
      return true;
    };

    const result = await backupDataDir({ dataDir, backupDir, sqliteBackup: snapshot });

    expect(result.snapshots).toBe(1);
    await expectOwnerOnly(backupDir);
  });

  it("does not change a backup folder that was already there, only the copy inside", async () => {
    const dataDir = path.join(work, "data");
    const backupDir = path.join(work, "shared-drive");
    await mkdir(dataDir);
    await writeFile(path.join(dataDir, "cloud-wine.sqlite"), "database");
    await mkdir(backupDir, { mode: 0o755 });

    const result = await backupDataDir({ dataDir, backupDir, sqliteBackup: async () => false });

    expect(await mode(backupDir)).toBe(0o755);
    await expectOwnerOnly(result.path);
  });
});

describe("install scripts", () => {
  // npm 12 runs a package's install script only when package.json names it
  // under allowScripts; without that, better-sqlite3 has no compiled part and
  // the app cannot open its database. Each version is named, so a bumped
  // version has to be named again: this test says so.
  it("names every package in the lockfile that has an install script", () => {
    const root = path.resolve(__dirname, "..");
    const lock = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8")) as {
      packages: Record<string, { version: string; hasInstallScript?: boolean }>;
    };
    const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
      allowScripts?: Record<string, boolean>;
    };
    const withScripts = Object.entries(lock.packages)
      .filter(([, entry]) => entry.hasInstallScript)
      .map(([where, entry]) => `${where.slice(where.lastIndexOf("node_modules/") + 13)}@${entry.version}`);

    expect(Object.keys(manifest.allowScripts ?? {}).sort()).toEqual([...new Set(withScripts)].sort());
    expect(manifest.allowScripts?.["better-sqlite3@" + lock.packages["node_modules/better-sqlite3"].version]).toBe(true);
  });
});
