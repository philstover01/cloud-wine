import { type Db, listLog } from "@/lib/db";
import type { MapBottle } from "./pins";

/** Every bottle ever logged, in the cellar or drunk, with its wine's point. One query. */
export function mapBottles(db: Db): MapBottle[] {
  return listLog(db).map(({ bottle, wine }) => ({
    wineId: wine.id,
    producer: wine.producer,
    name: wine.name,
    vintage: wine.vintage,
    appellation: wine.appellation,
    region: wine.region,
    country: wine.country,
    lat: wine.lat,
    lng: wine.lng,
    inCellar: bottle.status === "in_cellar",
  }));
}
