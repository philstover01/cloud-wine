import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const WINE_COLOURS = ["red", "white", "rose", "orange"] as const;
export type WineColour = (typeof WINE_COLOURS)[number];

export const BOTTLE_STATUSES = ["in_cellar", "consumed"] as const;
export type BottleStatus = (typeof BOTTLE_STATUSES)[number];

export const CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

/** Where a wine stands in the research queue. */
export const RESEARCH_JOB_STATUSES = ["waiting", "running", "done", "failed"] as const;
export type ResearchJobStatus = (typeof RESEARCH_JOB_STATUSES)[number];

/** Why the research queue has stopped for now. */
export const RESEARCH_PAUSE_REASONS = ["rate_limit", "usage_limit", "sign_in", "setup"] as const;
export type ResearchPauseReason = (typeof RESEARCH_PAUSE_REASONS)[number];

/** A link the research drew on. */
export type ResearchSource = { title: string; url: string };

// Timestamps are ISO 8601 strings in UTC, written by the repositories.

export const wines = sqliteTable(
  "wines",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    producer: text("producer").notNull(),
    name: text("name").notNull(),
    /** Null means non-vintage. */
    vintage: integer("vintage"),
    appellation: text("appellation"),
    region: text("region"),
    country: text("country"),
    grapes: text("grapes", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    colour: text("colour", { enum: WINE_COLOURS }),
    /** Free text for now: still, sparkling, fortified, sweet… */
    style: text("style"),
    lat: real("lat"),
    lng: real("lng"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    check("wines_colour_check", sql`${t.colour} is null or ${t.colour} in ('red', 'white', 'rose', 'orange')`),
  ],
);

export const bottles = sqliteTable(
  "bottles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    wineId: integer("wine_id")
      .notNull()
      .references(() => wines.id, { onDelete: "cascade" }),
    status: text("status", { enum: BOTTLE_STATUSES }).notNull().default("in_cellar"),
    addedAt: text("added_at").notNull(),
    consumedAt: text("consumed_at"),
    /** 1 to 5. */
    rating: integer("rating"),
    note: text("note"),
  },
  (t) => [
    index("bottles_wine_id_idx").on(t.wineId),
    index("bottles_status_idx").on(t.status),
    check("bottles_status_check", sql`${t.status} in ('in_cellar', 'consumed')`),
    check("bottles_rating_check", sql`${t.rating} is null or ${t.rating} between 1 and 5`),
  ],
);

export const research = sqliteTable(
  "research",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    wineId: integer("wine_id")
      .notNull()
      .references(() => wines.id, { onDelete: "cascade" }),
    // The drinking window, as calendar years ("Drink by 2031").
    readyFrom: integer("ready_from"),
    peak: integer("peak"),
    drinkBy: integer("drink_by"),
    /** Rung of the confidence ladder in docs/ROADMAP.md, 1 to 4. */
    rung: integer("rung").notNull(),
    confidence: text("confidence", { enum: CONFIDENCE_LEVELS }).notNull(),
    /** The one-line reason shown beside the window. */
    reason: text("reason").notNull(),
    sources: text("sources", { mode: "json" }).$type<ResearchSource[]>().notNull().default(sql`'[]'`),
    /**
     * False for research a provider found; true for a row holding the dates a
     * person set by hand (see repositories/research.ts).
     */
    overridden: integer("overridden", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull(),
    /** Who ran the research (account identifier), when known. */
    createdBy: text("created_by"),
  },
  (t) => [
    index("research_wine_id_idx").on(t.wineId, t.createdAt),
    check("research_rung_check", sql`${t.rung} between 1 and 4`),
    check("research_confidence_check", sql`${t.confidence} in ('high', 'medium', 'low')`),
  ],
);

/**
 * The research queue: one row per wine waiting for research in the current
 * round. Finished rows stay until the next round starts, so progress can be
 * shown ("12 of 87 researched"). See repositories/researchJobs.ts.
 */
export const researchJobs = sqliteTable(
  "research_jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    wineId: integer("wine_id")
      .notNull()
      .references(() => wines.id, { onDelete: "cascade" }),
    /** True to research the wine even if it already has research. */
    again: integer("again", { mode: "boolean" }).notNull().default(false),
    /** Who asked (account identifier), when known; becomes `research.created_by`. */
    createdBy: text("created_by"),
    status: text("status", { enum: RESEARCH_JOB_STATUSES }).notNull().default("waiting"),
    /** How many times the research has been started. */
    attempts: integer("attempts").notNull().default(0),
    /** Not to be tried before this time (after a failure); null means any time. */
    notBefore: text("not_before"),
    /** What went wrong last time, for whoever runs the server. */
    lastError: text("last_error"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("research_jobs_status_idx").on(t.status, t.id),
    index("research_jobs_wine_id_idx").on(t.wineId),
    check("research_jobs_status_check", sql`${t.status} in ('waiting', 'running', 'done', 'failed')`),
  ],
);

/** One row (id 1): whether the research queue is paused, why, and until when. */
export const researchQueueState = sqliteTable(
  "research_queue_state",
  {
    id: integer("id").primaryKey(),
    pausedReason: text("paused_reason", { enum: RESEARCH_PAUSE_REASONS }),
    /** When the queue tries again by itself. */
    pausedUntil: text("paused_until"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [check("research_queue_state_single_row", sql`${t.id} = 1`)],
);

export const photos = sqliteTable(
  "photos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    bottleId: integer("bottle_id")
      .notNull()
      .references(() => bottles.id, { onDelete: "cascade" }),
    /** Relative to DATA_DIR, for example "photos/2026/abc.jpg". */
    path: text("path").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("photos_bottle_id_idx").on(t.bottleId)],
);

export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Calendar date, YYYY-MM-DD. */
  date: text("date").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull(),
});

export const eventBottles = sqliteTable(
  "event_bottles",
  {
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    bottleId: integer("bottle_id")
      .notNull()
      .references(() => bottles.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.bottleId] }), index("event_bottles_bottle_id_idx").on(t.bottleId)],
);

export type Wine = typeof wines.$inferSelect;
export type Bottle = typeof bottles.$inferSelect;
export type Research = typeof research.$inferSelect;
export type ResearchJob = typeof researchJobs.$inferSelect;
export type Photo = typeof photos.$inferSelect;
export type CellarEvent = typeof events.$inferSelect;
