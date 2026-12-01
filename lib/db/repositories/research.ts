import { desc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type Confidence, type Research, type ResearchSource, research } from "../schema";

export type ResearchInput = {
  wineId: number;
  readyFrom?: number | null;
  peak?: number | null;
  drinkBy?: number | null;
  rung: 1 | 2 | 3 | 4;
  confidence: Confidence;
  reason: string;
  sources?: ResearchSource[];
  overridden?: boolean;
  createdBy?: string | null;
};

export function addResearch(db: Db, input: ResearchInput, clock: Clock = systemClock): Research {
  return db
    .insert(research)
    .values({ ...input, sources: input.sources ?? [], createdAt: timestamp(clock) })
    .returning()
    .get();
}

/** Every research result for a wine, newest first. */
export function listResearch(db: Db, wineId: number): Research[] {
  return db
    .select()
    .from(research)
    .where(eq(research.wineId, wineId))
    .orderBy(desc(research.createdAt), desc(research.id))
    .all();
}

/** The most recent research result for a wine, if it has any. */
export function getLatestResearch(db: Db, wineId: number): Research | undefined {
  return db
    .select()
    .from(research)
    .where(eq(research.wineId, wineId))
    .orderBy(desc(research.createdAt), desc(research.id))
    .limit(1)
    .get();
}

export function updateResearch(
  db: Db,
  id: number,
  changes: Partial<Pick<ResearchInput, "readyFrom" | "peak" | "drinkBy" | "reason" | "overridden">>,
): Research | undefined {
  return db.update(research).set(changes).where(eq(research.id, id)).returning().get();
}
