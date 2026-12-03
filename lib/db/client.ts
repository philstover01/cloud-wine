import fs from "node:fs";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { getDataDir, getDatabasePath, getMigrationsDir } from "./config";
import { makeDataDirPrivateSync, makePrivateDirSync, PRIVATE_FILE_MODE } from "../private-files";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

export type OpenDatabaseOptions = {
  /** Defaults to DATA_DIR (or ./data). */
  dataDir?: string;
  /** Defaults to ./drizzle. */
  migrationsDir?: string;
};

export type OpenDatabase = {
  db: Db;
  path: string;
  close: () => void;
};

/**
 * Opens (creating if needed) the SQLite file under the data directory and
 * applies any pending migrations before returning.
 */
export function openDatabase(options: OpenDatabaseOptions = {}): OpenDatabase {
  const dataDir = options.dataDir ?? getDataDir();
  // Owner-only: the cellar, the photos and the sign-ins are nobody else's.
  makePrivateDirSync(dataDir);

  const file = getDatabasePath(dataDir);
  // SQLite would create the file readable by everyone; make it first, closed.
  // The -wal and -shm files it adds later take their permissions from this one.
  fs.closeSync(fs.openSync(file, "a", PRIVATE_FILE_MODE));
  makeDataDirPrivateSync(dataDir, file);
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: options.migrationsDir ?? getMigrationsDir() });

  return { db, path: file, close: () => sqlite.close() };
}

/**
 * Runs `work` inside one transaction: everything it writes is kept, or, if it
 * throws, nothing is. `work` gets a database to pass to repository functions.
 */
export function transaction<T>(db: Db, work: (tx: Db) => T): T {
  return db.transaction((tx) => work(tx as unknown as Db));
}

// One connection per process. Kept on globalThis so the dev server's module
// reloads reuse it instead of opening the file again.
const globalForDb = globalThis as typeof globalThis & { __cloudWineDb?: OpenDatabase };

/** The app's shared database, opened and migrated on first use. */
export function getDb(): Db {
  globalForDb.__cloudWineDb ??= openDatabase();
  return globalForDb.__cloudWineDb.db;
}

/** Closes the shared database. Mostly for tests and clean shutdown. */
export function closeDb(): void {
  globalForDb.__cloudWineDb?.close();
  globalForDb.__cloudWineDb = undefined;
}
