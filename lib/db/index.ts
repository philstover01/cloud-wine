// The only way the rest of the app reaches the database. Nothing outside
// lib/db/ may import better-sqlite3 or drizzle-orm (tests/db/boundary.test.ts).
export { closeDb, getDb, openDatabase, transaction } from "./client";
export type { Db, OpenDatabase, OpenDatabaseOptions } from "./client";
export { DATABASE_FILENAME, getDataDir, getDatabasePath, getMigrationsDir } from "./config";
export { systemClock } from "./clock";
export type { Clock } from "./clock";
export { BOTTLE_STATUSES, CONFIDENCE_LEVELS, RESEARCH_JOB_STATUSES, RESEARCH_PAUSE_REASONS, WINE_COLOURS } from "./schema";
export type {
  Bottle,
  BottlePlace,
  BottleStatus,
  Cabinet,
  CabinetRow,
  CabinetSection,
  CellarEvent,
  Confidence,
  Device,
  Member,
  Photo,
  Research,
  ResearchJob,
  ResearchJobStatus,
  ResearchPauseReason,
  ResearchGrapeSource,
  ResearchProfile,
  ResearchSource,
  ResearchedField,
  Wine,
  WineColour,
} from "./schema";
export * from "./repositories/wines";
export * from "./repositories/bottles";
export * from "./repositories/research";
export * from "./repositories/researchJobs";
export * from "./repositories/photos";
export * from "./repositories/cellar";
export * from "./repositories/log";
export * from "./repositories/events";
export * from "./repositories/members";
export * from "./repositories/cabinet";
