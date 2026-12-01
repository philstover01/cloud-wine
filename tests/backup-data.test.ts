// @vitest-environment node
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupDataDir, backupName, parseArgs } from "../scripts/backup-data.mjs";

const run = promisify(execFile);
const script = path.resolve(__dirname, "../scripts/backup-data.mjs");

// A local-time date, so the expected folder name does not depend on the time zone.
const NOON = new Date(2026, 11, 1, 12, 34, 56);
const noSqlite = async () => false;

let work: string;
let dataDir: string;
let backupDir: string;

beforeEach(async () => {
  work = await mkdtemp(path.join(tmpdir(), "cloud-wine-backup-"));
  dataDir = path.join(work, "data");
  backupDir = path.join(work, "backups");
  await mkdir(path.join(dataDir, "photos", "2026"), { recursive: true });
  await writeFile(path.join(dataDir, "cloud-wine.sqlite"), "database");
  await writeFile(path.join(dataDir, "cloud-wine.sqlite-wal"), "wal");
  await writeFile(path.join(dataDir, "cloud-wine.sqlite-shm"), "shm");
  await writeFile(path.join(dataDir, "photos", "2026", "label.jpg"), "photo");
});

afterEach(async () => {
  await rm(work, { recursive: true, force: true });
});

describe("backupName", () => {
  it("is the local date, zero-padded", () => {
    expect(backupName(new Date(2027, 0, 5, 3, 4, 5))).toBe("cloud-wine-2027-01-05");
  });

  it("adds the time when asked", () => {
    expect(backupName(NOON, true)).toBe("cloud-wine-2026-12-01-123456");
  });
});

describe("backupDataDir", () => {
  it("copies the whole data folder into a dated folder", async () => {
    const result = await backupDataDir({ dataDir, backupDir, now: NOON, sqliteBackup: noSqlite });

    expect(result.path).toBe(path.join(backupDir, "cloud-wine-2026-12-01"));
    expect(result.files).toBe(4);
    expect(result.snapshots).toBe(0);
    expect(await readFile(path.join(result.path, "cloud-wine.sqlite"), "utf8")).toBe("database");
    expect(await readFile(path.join(result.path, "cloud-wine.sqlite-wal"), "utf8")).toBe("wal");
    expect(await readFile(path.join(result.path, "photos", "2026", "label.jpg"), "utf8")).toBe(
      "photo",
    );
  });

  it("leaves the original data untouched", async () => {
    await backupDataDir({ dataDir, backupDir, now: NOON, sqliteBackup: noSqlite });
    expect((await readdir(dataDir)).sort()).toEqual([
      "cloud-wine.sqlite",
      "cloud-wine.sqlite-shm",
      "cloud-wine.sqlite-wal",
      "photos",
    ]);
  });

  it("uses the SQLite snapshot when available and skips the -wal and -shm files", async () => {
    const calls: string[] = [];
    const result = await backupDataDir({
      dataDir,
      backupDir,
      now: NOON,
      sqliteBackup: async (source, destination) => {
        calls.push(path.basename(source));
        await writeFile(destination, "snapshot");
        return true;
      },
    });

    expect(calls).toEqual(["cloud-wine.sqlite"]);
    expect(result.snapshots).toBe(1);
    expect(result.files).toBe(2);
    expect((await readdir(result.path)).sort()).toEqual(["cloud-wine.sqlite", "photos"]);
    expect(await readFile(path.join(result.path, "cloud-wine.sqlite"), "utf8")).toBe("snapshot");
  });

  it("adds the time to the name for a second backup on the same day", async () => {
    await backupDataDir({ dataDir, backupDir, now: NOON, sqliteBackup: noSqlite });
    const second = await backupDataDir({ dataDir, backupDir, now: NOON, sqliteBackup: noSqlite });
    expect(path.basename(second.path)).toBe("cloud-wine-2026-12-01-123456");
  });

  it("keeps the newest copies and removes older ones, leaving other folders alone", async () => {
    for (const name of ["cloud-wine-2026-11-27", "cloud-wine-2026-11-28", "holiday-photos"]) {
      await mkdir(path.join(backupDir, name), { recursive: true });
    }
    const result = await backupDataDir({
      dataDir,
      backupDir,
      now: NOON,
      keep: 2,
      sqliteBackup: noSqlite,
    });

    expect(result.pruned).toEqual(["cloud-wine-2026-11-27"]);
    expect((await readdir(backupDir)).sort()).toEqual([
      "cloud-wine-2026-11-28",
      "cloud-wine-2026-12-01",
      "holiday-photos",
    ]);
  });

  it("keeps everything when keep is 0", async () => {
    await mkdir(path.join(backupDir, "cloud-wine-2020-01-01"), { recursive: true });
    const result = await backupDataDir({
      dataDir,
      backupDir,
      now: NOON,
      keep: 0,
      sqliteBackup: noSqlite,
    });
    expect(result.pruned).toEqual([]);
    expect(await readdir(backupDir)).toHaveLength(2);
  });

  it("does not follow symlinks", async () => {
    await writeFile(path.join(work, "outside.txt"), "outside");
    await symlink(path.join(work, "outside.txt"), path.join(dataDir, "link.txt"));
    const result = await backupDataDir({ dataDir, backupDir, now: NOON, sqliteBackup: noSqlite });
    expect(await readdir(result.path)).not.toContain("link.txt");
  });

  it("fails clearly when the data folder is missing", async () => {
    await expect(
      backupDataDir({ dataDir: path.join(work, "nope"), backupDir, now: NOON }),
    ).rejects.toThrow(/Nothing to back up/);
  });

  it("refuses to back up into the data folder itself", async () => {
    await expect(
      backupDataDir({ dataDir, backupDir: path.join(dataDir, "backups"), now: NOON }),
    ).rejects.toThrow(/outside the data folder/);
    await expect(backupDataDir({ dataDir, backupDir: dataDir, now: NOON })).rejects.toThrow(
      /outside the data folder/,
    );
  });

  it("leaves no half-finished backup behind when a copy fails", async () => {
    await expect(
      backupDataDir({
        dataDir,
        backupDir,
        now: NOON,
        sqliteBackup: async () => {
          throw new Error("disk full");
        },
      }),
    ).rejects.toThrow("disk full");
    expect(await readdir(backupDir)).toEqual([]);
  });
});

describe("parseArgs", () => {
  it("defaults to ./data, a folder in the home directory, and 14 copies", () => {
    const options = parseArgs([], {});
    expect(options.dataDir).toBe("./data");
    expect(path.basename(options.backupDir)).toBe("cloud-wine-backups");
    expect(options.keep).toBe(14);
  });

  it("reads DATA_DIR and BACKUP_DIR, and lets flags win", () => {
    const env = { DATA_DIR: "/srv/wine", BACKUP_DIR: "/mnt/a" };
    expect(parseArgs([], env)).toMatchObject({ dataDir: "/srv/wine", backupDir: "/mnt/a" });
    expect(parseArgs(["--to", "/mnt/b", "--keep", "30"], env)).toMatchObject({
      backupDir: "/mnt/b",
      keep: 30,
    });
  });

  it("rejects unknown or malformed arguments", () => {
    expect(() => parseArgs(["--delete-everything"], {})).toThrow(/Usage/);
    expect(() => parseArgs(["--keep", "lots"], {})).toThrow(/Usage/);
  });
});

describe("command line", () => {
  it("backs up DATA_DIR to the --to folder and reports where", async () => {
    // Real photos only: if sqlite3 is installed it would reject the fake database files.
    for (const suffix of ["", "-wal", "-shm"]) {
      await rm(path.join(dataDir, `cloud-wine.sqlite${suffix}`));
    }
    const { stdout } = await run(process.execPath, [script, "--to", backupDir], {
      env: { ...process.env, DATA_DIR: dataDir },
    });
    expect(stdout).toContain("Backed up");
    const [name] = await readdir(backupDir);
    expect(name).toMatch(/^cloud-wine-\d{4}-\d{2}-\d{2}$/);
    expect(await readFile(path.join(backupDir, name, "photos", "2026", "label.jpg"), "utf8")).toBe(
      "photo",
    );
  });

  it("exits with an error when there is nothing to back up", async () => {
    await expect(
      run(process.execPath, [script, "--to", backupDir], {
        env: { ...process.env, DATA_DIR: path.join(work, "nope") },
      }),
    ).rejects.toMatchObject({ code: 1 });
  });
});
