import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type Confidence, type Research, type ResearchGrapeSource, type ResearchPrice, type ResearchProfile, type ResearchSource, bottles, research } from "../schema";

/*
 * The `research` table holds two kinds of row, told apart by `overridden`:
 *
 * - found research (`overridden` false): what a provider found. Every run adds
 *   a row, so the history is kept; the newest is the one in force.
 * - hand rows (`overridden` true): the dates a person set themselves. Each
 *   change adds a row holding all of their dates as they then stand (null for
 *   a date they have left to the research); the newest is the one in force. On
 *   a hand row only the three dates, `created_at` and `created_by` mean
 *   anything.
 *
 * The functions below keep the two apart, so nothing else has to look at the flag.
 */

export type ResearchInput = {
  wineId: number;
  readyFrom?: number | null;
  peak?: number | null;
  drinkBy?: number | null;
  rung: 1 | 2 | 3 | 4;
  confidence: Confidence;
  reason: string;
  sources?: ResearchSource[];
  profile?: ResearchProfile | null;
  grapeSources?: ResearchGrapeSource[];
  price?: ResearchPrice | null;
  createdBy?: string | null;
};

export function addResearch(db: Db, input: ResearchInput, clock: Clock = systemClock): Research {
  return db
    .insert(research)
    .values({ ...input, sources: input.sources ?? [], profile: input.profile ?? null, grapeSources: input.grapeSources ?? [], price: input.price ?? null, overridden: false, createdAt: timestamp(clock) })
    .returning()
    .get();
}

const found = (wineId: number) => and(eq(research.wineId, wineId), eq(research.overridden, false));
const byHand = (wineId: number) => and(eq(research.wineId, wineId), eq(research.overridden, true));

/** Every research result for a wine, newest first. Dates set by hand are not in this list. */
export function listResearch(db: Db, wineId: number): Research[] {
  return db.select().from(research).where(found(wineId)).orderBy(desc(research.createdAt), desc(research.id)).all();
}

/** The most recent research result for a wine, if it has any. */
export function getLatestResearch(db: Db, wineId: number): Research | undefined {
  return db
    .select()
    .from(research)
    .where(found(wineId))
    .orderBy(desc(research.createdAt), desc(research.id))
    .limit(1)
    .get();
}

/**
 * Where the grapes come from, by wine, from each wine's newest research that
 * says: one query for the map. Wines whose newest research says nothing are
 * left out.
 */
export function listLatestGrapeSources(db: Db): Map<number, ResearchGrapeSource[]> {
  const rows = db
    .select({ wineId: research.wineId, grapeSources: research.grapeSources })
    .from(research)
    .where(eq(research.overridden, false))
    .orderBy(research.wineId, desc(research.createdAt), desc(research.id))
    .all();
  const latest = new Map<number, ResearchGrapeSource[]>();
  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.wineId)) continue;
    seen.add(row.wineId);
    if (row.grapeSources.length > 0) latest.set(row.wineId, row.grapeSources);
  }
  return latest;
}

/**
 * The price estimate by wine, from each wine's newest research: one query for
 * the export. Wines whose newest research found no price are left out.
 */
export function listLatestPrices(db: Db): Map<number, ResearchPrice> {
  const rows = db
    .select({ wineId: research.wineId, price: research.price })
    .from(research)
    .where(eq(research.overridden, false))
    .orderBy(research.wineId, desc(research.createdAt), desc(research.id))
    .all();
  const latest = new Map<number, ResearchPrice>();
  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.wineId)) continue;
    seen.add(row.wineId);
    if (row.price) latest.set(row.wineId, row.price);
  }
  return latest;
}

export function updateResearch(
  db: Db,
  id: number,
  changes: Partial<Pick<ResearchInput, "readyFrom" | "peak" | "drinkBy" | "reason">>,
): Research | undefined {
  return db.update(research).set(changes).where(eq(research.id, id)).returning().get();
}

/** The dates a person has set by hand for a wine. Null means "left to the research". */
export type ResearchOverride = {
  id: number;
  wineId: number;
  readyFrom: number | null;
  peak: number | null;
  drinkBy: number | null;
  createdAt: string;
  /** Who set them, when known. */
  createdBy: string | null;
};

export type ResearchOverrideInput = {
  wineId: number;
  readyFrom: number | null;
  peak: number | null;
  drinkBy: number | null;
  createdBy?: string | null;
};

const toOverride = (row: Research): ResearchOverride => ({
  id: row.id,
  wineId: row.wineId,
  readyFrom: row.readyFrom,
  peak: row.peak,
  drinkBy: row.drinkBy,
  createdAt: row.createdAt,
  createdBy: row.createdBy,
});

/**
 * Records a person's own dates for a wine as they now stand. All three null
 * records that they went back to the research. Earlier rows are kept.
 */
export function saveResearchOverride(db: Db, input: ResearchOverrideInput, clock: Clock = systemClock): ResearchOverride {
  const row = db
    .insert(research)
    .values({
      wineId: input.wineId,
      readyFrom: input.readyFrom,
      peak: input.peak,
      drinkBy: input.drinkBy,
      // Required by the table; they say nothing on a hand row.
      rung: 4,
      confidence: "low",
      reason: "Set by hand.",
      sources: [],
      overridden: true,
      createdAt: timestamp(clock),
      createdBy: input.createdBy ?? null,
    })
    .returning()
    .get();
  return toOverride(row);
}

/** A person's own dates for a wine as they stand now, if they ever set any. */
export function getResearchOverride(db: Db, wineId: number): ResearchOverride | undefined {
  const row = db
    .select()
    .from(research)
    .where(byHand(wineId))
    .orderBy(desc(research.createdAt), desc(research.id))
    .limit(1)
    .get();
  return row && toOverride(row);
}

/** Every change a person made to a wine's dates, newest first. */
export function listResearchOverrides(db: Db, wineId: number): ResearchOverride[] {
  return db
    .select()
    .from(research)
    .where(byHand(wineId))
    .orderBy(desc(research.createdAt), desc(research.id))
    .all()
    .map(toOverride);
}

/** The wines with at least one bottle in the cellar, oldest wine first. */
export function listWineIdsInCellar(db: Db): number[] {
  return db
    .selectDistinct({ wineId: bottles.wineId })
    .from(bottles)
    .where(eq(bottles.status, "in_cellar"))
    .orderBy(bottles.wineId)
    .all()
    .map((row) => row.wineId);
}
