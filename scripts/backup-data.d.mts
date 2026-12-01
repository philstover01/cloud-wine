// Types for backup-data.mjs (the project does not type-check plain JavaScript).

export const BACKUP_PREFIX: string;
export const DEFAULT_KEEP: number;

export type SqliteBackup = (source: string, destination: string) => Promise<boolean>;

export interface BackupOptions {
  dataDir: string;
  backupDir: string;
  now?: Date;
  keep?: number;
  sqliteBackup?: SqliteBackup;
}

export interface BackupResult {
  path: string;
  files: number;
  snapshots: number;
  pruned: string[];
}

export function backupName(now: Date, withTime?: boolean): string;
export const sqliteCliBackup: SqliteBackup;
export function backupDataDir(options: BackupOptions): Promise<BackupResult>;
export function parseArgs(
  argv: string[],
  env?: Record<string, string | undefined>,
): { dataDir: string; backupDir: string; keep: number };
