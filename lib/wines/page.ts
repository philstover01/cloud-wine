import type { WineColour } from "@/lib/ai/types";
import { dayKey } from "@/lib/cellar/consumed-details";
import { type Db, getWine, listBottles, listPhotos } from "@/lib/db";
import { type ResearchReport, researchReport } from "@/lib/research/report";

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
  country: string | null;
  grapes: string[];
  colour: WineColour | null;
  style: string | null;
  /** Address of the newest label photo, if the wine has one. */
  photo: string | null;
  /** The window, where the wine stands today, and the research behind it. */
  report: ResearchReport;
  /** Every bottle of the wine: in the cellar first (oldest first), then drunk (latest first). */
  bottles: WinePageBottle[];
};

/** "photos/2026/3f0c….jpg" (as stored) to the address the photo is served from. */
const photoAddress = (path: string): string | null => (path.startsWith("photos/") ? `/api/${path}` : null);

/** Undefined when the wine is not on the list. */
export function winePage(db: Db, wineId: number, today: Date = new Date()): WinePageData | undefined {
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

  const shown = (bottle: (typeof all)[number]): WinePageBottle => ({
    id: bottle.id,
    inCellar: bottle.status === "in_cellar",
    addedAt: bottle.addedAt,
    consumedAt: bottle.consumedAt,
    drunkOn: bottle.status === "in_cellar" || !bottle.consumedAt ? null : dayKey(new Date(bottle.consumedAt)),
    rating: bottle.rating,
    note: bottle.note?.trim() || null,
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
    country: wine.country,
    grapes: [...wine.grapes],
    colour: wine.colour,
    style: wine.style,
    photo: newest && photoAddress(newest.path),
    report: researchReport(db, wine.id, today),
    bottles: [...inCellar, ...drunk],
  };
}
