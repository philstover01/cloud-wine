import fs from "node:fs";
import path from "node:path";

/**
 * The cellar is private to the person who runs Cloud Wine: on a shared
 * computer, other accounts must not be able to read the database, the label
 * photos or the sign-ins. Folders are 0700 and files 0600 (owner only).
 */
export const PRIVATE_DIR_MODE = 0o700;
export const PRIVATE_FILE_MODE = 0o600;

/** The folders under DATA_DIR that the app itself fills. */
const PRIVATE_SUBFOLDERS = ["photos", "credentials"];
/** The database and the files SQLite keeps beside it. */
const DATABASE_COMPANIONS = ["", "-wal", "-shm", "-journal"];

// A file system without Unix permissions (some external drives) refuses
// chmod. The app still has to start there, so a refusal is not an error.
function chmodQuietly(target: string, mode: number): void {
  try {
    fs.chmodSync(target, mode);
  } catch {
    // Nothing to do: the file is gone, or the file system has no modes.
  }
}

/** Creates `dir` (and any missing parents) for its owner only, and closes it if it was open. */
export function makePrivateDirSync(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: PRIVATE_DIR_MODE });
  chmodQuietly(dir, PRIVATE_DIR_MODE);
}

/** Closes `dir` and everything in it to other accounts. Links are left alone. */
export function makePrivateTreeSync(dir: string): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  chmodQuietly(dir, PRIVATE_DIR_MODE);
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) makePrivateTreeSync(target);
    else if (entry.isFile()) chmodQuietly(target, PRIVATE_FILE_MODE);
  }
}

/**
 * Closes the data folder to other accounts: the folder itself, the database
 * files and the folders the app fills. Run each time the database is opened,
 * so an install made before this existed is put right at its next start.
 * Anything else a person keeps in the folder is not touched.
 */
export function makeDataDirPrivateSync(dataDir: string, databaseFile: string): void {
  chmodQuietly(dataDir, PRIVATE_DIR_MODE);
  for (const suffix of DATABASE_COMPANIONS) {
    const file = databaseFile + suffix;
    if (fs.existsSync(file)) chmodQuietly(file, PRIVATE_FILE_MODE);
  }
  for (const name of PRIVATE_SUBFOLDERS) makePrivateTreeSync(path.join(dataDir, name));
}
