import { type Db, type ResearchJobStatus, getResearchPause, listCellar, listResearchJobs } from "@/lib/db";
import { windowInForce } from "@/lib/research/own-dates";
import { researchStateOf } from "@/lib/research/state";
import { drinkStatus } from "@/lib/research/status";
import { placesByWine } from "@/lib/cabinet/addresses";
import { type CellarWine, sortByUrgency } from "./list";

/** "photos/2026/3f0c….jpg" (as stored) to the address the photo is served from. */
const photoAddress = (path: string | null): string | null =>
  path?.startsWith("photos/") ? `/api/${path}` : null;

/**
 * The cellar home list: every wine with a bottle in the cellar, with its
 * bottle count and where it stands today, most urgent first. The dates are the
 * ones in force (a person's own over the researched ones), as everywhere else.
 */
export function cellarInventory(db: Db, today: Date = new Date()): CellarWine[] {
  // Each wine's newest job in the queue's current round (later rows are newer).
  const jobs = new Map<number, ResearchJobStatus>();
  for (const job of listResearchJobs(db)) jobs.set(job.wineId, job.status);
  const paused = Boolean(getResearchPause(db));
  const places = placesByWine(db);

  return sortByUrgency(
    listCellar(db).map(({ wine, bottles, research, own, photoPath }) => {
      const inForce = windowInForce(research, own);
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
        grapes: wine.grapes,
        colour: wine.colour,
        bottles,
        status: drinkStatus(inForce.window, today),
        window: inForce.window,
        own: inForce.own,
        confidence: research?.confidence ?? null,
        photo: photoAddress(photoPath),
        research: researchStateOf(jobs.get(wine.id), research !== null, paused),
        places: places.get(wine.id) ?? [],
      };
    }),
  );
}
