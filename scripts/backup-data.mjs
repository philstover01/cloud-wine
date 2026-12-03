#!/usr/bin/env node
// Makes a dated copy of the cellar data (the SQLite file and the label photos).
//
//   npm run backup                      copy DATA_DIR to ~/cloud-wine-backups/cloud-wine-YYYY-MM-DD
//   npm run backup -- --to /Volumes/X   choose where the copies go (or set BACKUP_DIR)
//   npm run backup -- --keep 30         keep the newest 30 copies (default 14, 0 keeps all)
//
// DATA_DIR is read the same way the app reads it (default ./data).
// SQLite files are snapshotted with the `sqlite3` command when it is installed
// (macOS ships it), which is safe while the app is running. Without it they are
// copied as plain files together with their -wal and -shm companions.
// Copies are for their owner only: folders 0700 and files 0600, whatever the
// originals were, and the backup folder is made 0700 when this script creates it.
// See docs/SELF_HOST.md.
import { execFile } from "node:child_process";
import { chmod, cp, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const BACKUP_PREFIX = "cloud-wine-";
export const DEFAULT_KEEP = 14;

const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;

const BACKUP_NAME = /^cloud-wine-\d{4}-\d{2}-\d{2}(-\d{6})?$/;
const SQLITE_FILE = /\.(sqlite3?|db)$/i;
const SQLITE_COMPANION = /-(wal|shm|journal)$/i;

const pad = (n) => String(n).padStart(2, "0");

/** `cloud-wine-2026-12-01`, in the machine's local time. */
export function backupName(now, withTime = false) {
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return BACKUP_PREFIX + (withTime ? `${day}-${time}` : day);
}

/**
 * Snapshot one SQLite file with the sqlite3 command line tool.
 * Resolves true when the snapshot was written, false when sqlite3 is not
 * installed or fails, in which case the caller copies the file instead.
 */
export function sqliteCliBackup(source, destination) {
  return new Promise((resolve, reject) => {
    // sqlite3 dot-commands take the file name in single quotes; a quote inside is doubled.
    const quoted = `'${destination.replaceAll("'", "''")}'`;
    execFile("sqlite3", [source, `.backup ${quoted}`], (error) => {
      if (!error) return resolve(true);
      if (error.code !== "ENOENT") {
        // A plain copy is better than no backup; say why the snapshot was skipped.
        console.warn(`sqlite3 could not snapshot ${source}; copying the file instead.`);
      }
      rm(destination, { force: true }).then(() => resolve(false), reject);
    });
  });
}

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

// A drive without Unix permissions refuses chmod; the copy is still worth having.
async function ownerOnly(target, mode) {
  await chmod(target, mode).catch(() => {});
}

async function copyTree(source, destination, sqliteBackup, counts) {
  await mkdir(destination, { recursive: true, mode: PRIVATE_DIR });
  await ownerOnly(destination, PRIVATE_DIR);
  const entries = await readdir(source, { withFileTypes: true });
  const snapshotted = new Set();

  // SQLite files first, so we know which -wal/-shm companions are already folded in.
  for (const entry of entries) {
    if (!entry.isFile() || !SQLITE_FILE.test(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (await sqliteBackup(from, to)) {
      snapshotted.add(entry.name);
      counts.snapshots += 1;
    } else {
      await cp(from, to, { preserveTimestamps: true });
    }
    await ownerOnly(to, PRIVATE_FILE);
    counts.files += 1;
  }

  for (const entry of entries) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      await copyTree(from, to, sqliteBackup, counts);
    } else if (entry.isFile() && !SQLITE_FILE.test(entry.name)) {
      const base = entry.name.replace(SQLITE_COMPANION, "");
      if (base !== entry.name && snapshotted.has(base)) continue;
      await cp(from, to, { preserveTimestamps: true });
      await ownerOnly(to, PRIVATE_FILE);
      counts.files += 1;
    }
    // Symlinks and other special files are left out.
  }
}

/**
 * Copy `dataDir` into a new dated folder under `backupDir`, then delete the
 * oldest dated folders beyond `keep`.
 */
export async function backupDataDir({
  dataDir,
  backupDir,
  now = new Date(),
  keep = DEFAULT_KEEP,
  sqliteBackup = sqliteCliBackup,
}) {
  const source = path.resolve(dataDir);
  const root = path.resolve(backupDir);

  if (!Number.isInteger(keep) || keep < 0) {
    throw new Error("--keep must be a whole number, 0 or more.");
  }
  const info = await stat(source).catch(() => null);
  if (!info?.isDirectory()) {
    throw new Error(`Nothing to back up: ${source} is not a folder. Check DATA_DIR.`);
  }
  if (isInside(root, source)) {
    throw new Error(`The backup folder (${root}) must be outside the data folder (${source}).`);
  }

  // Owner-only when this script makes it. A folder that was already there is
  // left as it is (it may be a shared drive); the dated copies inside are closed.
  await mkdir(root, { recursive: true, mode: PRIVATE_DIR });
  let name = backupName(now);
  if (await exists(path.join(root, name))) name = backupName(now, true);
  const target = path.join(root, name);
  if (await exists(target)) {
    throw new Error(`A backup named ${name} already exists. Try again in a moment.`);
  }

  // Build under a temporary name so a failed run never looks like a finished backup.
  const partial = path.join(root, `.${name}.partial`);
  await rm(partial, { recursive: true, force: true });
  const counts = { files: 0, snapshots: 0 };
  try {
    await copyTree(source, partial, sqliteBackup, counts);
    await rename(partial, target);
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }

  const pruned = [];
  if (keep > 0) {
    const dated = (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && BACKUP_NAME.test(entry.name))
      .map((entry) => entry.name)
      .sort();
    for (const old of dated.slice(0, Math.max(0, dated.length - keep))) {
      await rm(path.join(root, old), { recursive: true, force: true });
      pruned.push(old);
    }
  }

  return { path: target, files: counts.files, snapshots: counts.snapshots, pruned };
}

/** Turn command-line arguments and the environment into options for backupDataDir. */
export function parseArgs(argv, env = process.env) {
  const options = {
    dataDir: env.DATA_DIR?.trim() || "./data",
    backupDir: env.BACKUP_DIR?.trim() || path.join(homedir(), "cloud-wine-backups"),
    keep: DEFAULT_KEEP,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === "--to" && value) {
      options.backupDir = value;
      i += 1;
    } else if (arg === "--keep" && value !== undefined && /^\d+$/.test(value)) {
      options.keep = Number(value);
      i += 1;
    } else {
      throw new Error(`Usage: npm run backup -- [--to <folder>] [--keep <number>]`);
    }
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await backupDataDir(parseArgs(process.argv.slice(2)));
    const how =
      result.snapshots > 0 ? "database snapshotted with sqlite3" : "files copied as they were";
    console.log(`Backed up ${result.files} file${result.files === 1 ? "" : "s"} to ${result.path} (${how}).`);
    if (result.pruned.length > 0) {
      console.log(`Removed ${result.pruned.length} older backup(s): ${result.pruned.join(", ")}`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
