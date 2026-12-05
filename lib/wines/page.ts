import type { AiMember } from "@/lib/ai";
import type { WineColour } from "@/lib/ai/types";
import { dayKey } from "@/lib/cellar/consumed-details";
import { type Db, type ResearchedField, getWine, listBottles, listEventLinks, listPhotos } from "@/lib/db";
import { eventDay } from "@/lib/events/events";
import { type LadderRung, placeLadder } from "@/lib/origins/ladder";
import { type ResearchReport, researchReport } from "@/lib/research/report";
import { type BottleSpot, cabinetLayout, placesByBottle } from "@/lib/cabinet/places";
import { isPaidCents } from "@/lib/value/money";

/** One bottle of a wine, as the wine page shows it. */
export type WinePageBottle = {
  id: number;
  inCellar: boolean;
  /** ISO 8601, UTC. */
  addedAt: string;
  consumedAt: string | null;
  /** The day it was drunk where the app runs, "2026-12-02"; null for a bottle in the cellar. */
  drunkOn: string | null;
  /** 1 to 5, when the bottle was rated. */
  rating: number | null;
  note: string | null;
  /** The event the bottle was opened at, if it belongs to one. */
  event: { id: number; name: string } | null;
  /** Where a bottle in the cellar sits in the cabinet, when that has been noted. */
  place?: BottleSpot | null;
  /** What was paid for it, in US cents, when noted. */
  paidCents?: number | null;
};

/** An event at which the wine was opened. */
export type WinePageEvent = {
  id: number;
  name: string;
  /** "November 26, 2026". */
  day: string;
  /** How many bottles of this wine were opened at it. */
  bottles: number;
};

/** Everything the wine page shows about one wine. */
export type WinePageData = {
  id: number;
  producer: string;
  name: string;
  /** Null means non-vintage. */
  vintage: number | null;
  appellation: string | null;
  region: string | null;
  subRegion: string | null;
  country: string | null;
  vineyard: string | null;
  /** Where the wine is from, broadest first: country, region, sub-region, appellation, vineyard (`placeLadder`). */
  ladder: LadderRung[];
  grapes: string[];
  colour: WineColour | null;
  style: string | null;
  /** The details research filled in because the label did not give them. */
  fromResearch: ResearchedField[];
  /** Address of the newest label photo, if the wine has one. */
  photo: string | null;
  /** The window, where the wine stands today, and the research behind it. */
  report: ResearchReport;
  /** Every bottle of the wine: in the cellar first (oldest first), then drunk (latest first). */
  bottles: WinePageBottle[];
  /** The events the wine was opened at, the latest first. */
  events: WinePageEvent[];
  /** True once the household has set up a cabinet, so bottles can be given a place. */
  hasCabinet?: boolean;
};

/** "photos/2026/3f0c….jpg" (as stored) to the address the photo is served from. */
const photoAddress = (path: string): string | null => (path.startsWith("photos/") ? `/api/${path}` : null);

/** Undefined when the wine is not on the list. */
export function winePage(db: Db, wineId: number, today: Date = new Date(), asker?: AiMember): WinePageData | undefined {
  const wine = getWine(db, wineId);
  if (!wine) return undefined;

  const all = listBottles(db, { wineId });

  // The newest photo of any bottle of the wine, as on the cellar list.
  let newest: { id: number; path: string } | null = null;
  for (const bottle of all) {
    for (const photo of listPhotos(db, bottle.id)) {
      if (!newest || photo.id > newest.id) newest = photo;
    }
  }

  // The events the wine's bottles were opened at, the latest first.
  const eventOf = new Map<number, { id: number; name: string }>();
  const events = new Map<number, WinePageEvent>();
  for (const { event, bottle } of listEventLinks(db, { wineId })) {
    eventOf.set(bottle.id, { id: event.id, name: event.name });
    const seen = events.get(event.id);
    if (seen) seen.bottles += 1;
    else events.set(event.id, { id: event.id, name: event.name, day: eventDay(event.date), bottles: 1 });
  }

  const spots = placesByBottle(db);
  const shown = (bottle: (typeof all)[number]): WinePageBottle => ({
    id: bottle.id,
    inCellar: bottle.status === "in_cellar",
    addedAt: bottle.addedAt,
    consumedAt: bottle.consumedAt,
    drunkOn: bottle.status === "in_cellar" || !bottle.consumedAt ? null : dayKey(new Date(bottle.consumedAt)),
    rating: bottle.rating,
    note: bottle.note?.trim() || null,
    event: bottle.status === "in_cellar" ? null : (eventOf.get(bottle.id) ?? null),
    place: bottle.status === "in_cellar" ? (spots.get(bottle.id) ?? null) : null,
    paidCents: isPaidCents(bottle.paidCents) ? bottle.paidCents : null,
  });
  const inCellar = all.filter((bottle) => bottle.status === "in_cellar").map(shown);
  const drunk = all
    .filter((bottle) => bottle.status !== "in_cellar")
    .map(shown)
    .sort((a, b) => (b.consumedAt ?? "").localeCompare(a.consumedAt ?? "") || b.id - a.id);

  return {
    id: wine.id,
    producer: wine.producer,
    name: wine.name,
    vintage: wine.vintage,
    appellation: wine.appellation,
    region: wine.region,
    subRegion: wine.subRegion,
    country: wine.country,
    vineyard: wine.vineyard,
    ladder: placeLadder(wine),
    grapes: [...wine.grapes],
    colour: wine.colour,
    style: wine.style,
    fromResearch: [...wine.fromResearch],
    photo: newest && photoAddress(newest.path),
    report: researchReport(db, wine.id, today, asker),
    bottles: [...inCellar, ...drunk],
    events: [...events.values()],
    hasCabinet: cabinetLayout(db).some((cabinet) => cabinet.sections.length > 0),
  };
}
