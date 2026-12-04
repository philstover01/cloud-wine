import { type Db, listLog } from "@/lib/db";
import { wholeAreaOrigin } from "@/lib/origins/lookup";
import type { MapBottle } from "./pins";

/**
 * Every bottle ever logged, in the cellar or drunk, with its wine's point. One
 * query. A wine whose place is a whole state or country is shown at that
 * area's shared point and under its name (`wholeAreaOrigin`), so every
 * "California" wine is one place on the map; the wine's own point is left as
 * it is in the database.
 */
export function mapBottles(db: Db): MapBottle[] {
  return listLog(db).map(({ bottle, wine }) => {
    const area = wholeAreaOrigin(wine);
    return {
      wineId: wine.id,
      producer: wine.producer,
      name: wine.name,
      vintage: wine.vintage,
      appellation: wine.appellation,
      region: wine.region,
      country: wine.country,
      lat: area?.lat ?? wine.lat,
      lng: area?.lng ?? wine.lng,
      ...(area ? { area: area.name } : {}),
      inCellar: bottle.status === "in_cellar",
    };
  });
}
