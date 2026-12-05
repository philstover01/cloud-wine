import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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

/** A detail of a wine that research can fill in when the label did not say. */
export type ResearchedField = "appellation" | "subRegion" | "region" | "country" | "vineyard" | "grapes";

/** A link the research drew on. */
export type ResearchSource = { title: string; url: string };

/** One area the grapes of a broadly labeled wine come from, with the page that says so when there is one. */
export type ResearchGrapeSource = { area: string; source: ResearchSource | null };

/** "About this wine", in the app's own words (see `WineProfile` in lib/ai/types.ts). */
export type ResearchProfile = { style: string | null; taste: string | null; producer: string | null; foods: string[] };

/**
 * An estimated current retail price range for one bottle, in whole US dollars
 * (see `PriceEstimate` in lib/ai/types.ts). Never an appraisal.
 */
export type ResearchPrice = {
  low: number;
  high: number;
  confidence: Confidence;
  sources: ResearchSource[];
  /** The day the prices were seen ("2026-12-04"), when the research said; the research's own date otherwise. */
  asOf: string | null;
};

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
    /** Between the region and the appellation: "Central Coast", "Montalcino". */
    subRegion: text("sub_region"),
    country: text("country"),
    /** A vineyard or cru the label names: "Vigna Piaggia", "Bien Nacido Vineyard". */
    vineyard: text("vineyard"),
    grapes: text("grapes", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    colour: text("colour", { enum: WINE_COLOURS }),
    /** Free text for now: still, sparkling, fortified, sweet… */
    style: text("style"),
    lat: real("lat"),
    lng: real("lng"),
    /** The details that research filled in, not a person. One leaves the list when a person changes it. */
    fromResearch: text("from_research", { mode: "json" }).$type<ResearchedField[]>().notNull().default(sql`'[]'`),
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
    /**
     * What the household paid for this bottle, in US cents; null when not noted.
     * Checked in lib/value/money.ts (an added column cannot carry a check in SQLite).
     */
    paidCents: integer("paid_cents"),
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
    /** About the wine itself, from the same research; null when it found nothing reliable, and on rows of dates set by hand. */
    profile: text("profile", { mode: "json" }).$type<ResearchProfile>(),
    /**
     * Where the grapes come from, for a wine labeled with a whole state or
     * country because it blends several areas. Empty when research did not
     * say, or the wine's place is narrower than that.
     */
    grapeSources: text("grape_sources", { mode: "json" }).$type<ResearchGrapeSource[]>().notNull().default(sql`'[]'`),
    /** An estimated retail price range per bottle from the same research; null when it found no reliable price, and on hand rows. */
    price: text("price", { mode: "json" }).$type<ResearchPrice>(),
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

/**
 * A person in the household. Created by a completed Sign in with ChatGPT on
 * the host, or by a local command when the AI provider needs no sign-in.
 */
export const members = sqliteTable(
  "members",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    /**
     * The person's Sign in with ChatGPT account on this install (the name of
     * their credential file, derived from the issued client ID and `sub`).
     * Null for a member added by the local command.
     */
    accountId: text("account_id"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("members_account_id_idx").on(t.accountId)],
);

/** A phone or browser paired to a member. Only a hash of its session token is kept. */
export const devices = sqliteTable(
  "devices",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    /** What kind of device it looked like when it paired, for the host's list. */
    label: text("label").notNull(),
    createdAt: text("created_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
  },
  (t) => [uniqueIndex("devices_token_hash_idx").on(t.tokenHash), index("devices_member_id_idx").on(t.memberId)],
);

/** One-time, short-lived codes that pair a device to a member. Only a hash is kept. */
export const pairingCodes = sqliteTable(
  "pairing_codes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    memberId: integer("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    usedAt: text("used_at"),
  },
  (t) => [uniqueIndex("pairing_codes_code_hash_idx").on(t.codeHash)],
);

/**
 * A cabinet the household keeps wine in (most have one). Its sections are the
 * racks or shelves, left to right; each section's rows are numbered from the
 * top down starting at 1. See lib/cabinet/layout.ts.
 */
export const cabinets = sqliteTable("cabinets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Order among the household's cabinets, from 0. */
  position: integer("position").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

/** A rack or shelf of a cabinet ("Left rack"), in order left to right. */
export const cabinetSections = sqliteTable(
  "cabinet_sections",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cabinetId: integer("cabinet_id")
      .notNull()
      .references(() => cabinets.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Order within the cabinet, left to right, from 0. */
    position: integer("position").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("cabinet_sections_cabinet_id_idx").on(t.cabinetId, t.position)],
);

/**
 * One row of a section. A row of slots holds `across` by `depth` bottles, one
 * to a slot (a peg row of six is 2 across, 3 deep); a bin row holds up to
 * `bin_capacity` bottles with no slots.
 */
export const cabinetRows = sqliteTable(
  "cabinet_rows",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sectionId: integer("section_id")
      .notNull()
      .references(() => cabinetSections.id, { onDelete: "cascade" }),
    /** From the top, starting at 1. */
    number: integer("number").notNull(),
    across: integer("across").notNull().default(1),
    depth: integer("depth").notNull().default(1),
    /** Null for a row of slots; how many bottles the bin holds otherwise. */
    binCapacity: integer("bin_capacity"),
  },
  (t) => [
    uniqueIndex("cabinet_rows_section_number_idx").on(t.sectionId, t.number),
    check("cabinet_rows_number_check", sql`${t.number} >= 1`),
    check("cabinet_rows_across_check", sql`${t.across} between 1 and 12`),
    check("cabinet_rows_depth_check", sql`${t.depth} between 1 and 6`),
    check("cabinet_rows_bin_check", sql`${t.binCapacity} is null or ${t.binCapacity} between 1 and 200`),
  ],
);

/**
 * Where a bottle in the cellar sits. A bottle in a row of slots has its slot
 * (across from the left as you face the rack, depth from the front, both from
 * 1); a bottle in a bin has neither. The unique index means no slot ever holds
 * two bottles (SQLite counts nulls as distinct, so a bin holds several). A
 * bottle that is opened loses its place (repositories/bottles.ts).
 */
export const bottlePlaces = sqliteTable(
  "bottle_places",
  {
    bottleId: integer("bottle_id")
      .primaryKey()
      .references(() => bottles.id, { onDelete: "cascade" }),
    rowId: integer("row_id")
      .notNull()
      .references(() => cabinetRows.id, { onDelete: "cascade" }),
    across: integer("across"),
    depth: integer("depth"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("bottle_places_slot_idx").on(t.rowId, t.across, t.depth),
    check("bottle_places_slot_check", sql`(${t.across} is null) = (${t.depth} is null)`),
  ],
);

export type Wine = typeof wines.$inferSelect;
export type Member = typeof members.$inferSelect;
export type Device = typeof devices.$inferSelect;
export type Bottle = typeof bottles.$inferSelect;
export type Research = typeof research.$inferSelect;
export type ResearchJob = typeof researchJobs.$inferSelect;
export type Photo = typeof photos.$inferSelect;
export type CellarEvent = typeof events.$inferSelect;
export type Cabinet = typeof cabinets.$inferSelect;
export type CabinetSection = typeof cabinetSections.$inferSelect;
export type CabinetRow = typeof cabinetRows.$inferSelect;
export type BottlePlace = typeof bottlePlaces.$inferSelect;
