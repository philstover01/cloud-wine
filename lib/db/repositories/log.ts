import { asc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Bottle, type Wine, bottles, wines } from "../schema";

/** One bottle ever logged, with the wine it is a bottle of. */
export type LogRow = { bottle: Bottle; wine: Wine };

/**
 * Every bottle ever logged, in the cellar or drunk, in the order they were
 * logged. One query however many bottles there are.
 */
export function listLog(db: Db): LogRow[] {
  return db
    .select({ bottle: bottles, wine: wines })
    .from(bottles)
    .innerJoin(wines, eq(bottles.wineId, wines.id))
    .orderBy(asc(bottles.id))
    .all();
}
