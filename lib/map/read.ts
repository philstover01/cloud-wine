import { type Db, listLatestGrapeSources, listLog } from "@/lib/db";
import { placePath } from "@/lib/origins/ladder";
import { grapeAreaOrigin, wholeAreaOrigin } from "@/lib/origins/lookup";
import type { MapBottle } from "./pins";

/**
 * Every bottle ever logged, in the cellar or drunk, with its wine's point. One
 * query for the bottles and one for where grapes come from. A wine whose place
 * is a whole state or country is shown where research says its grapes come
 * from, when the table knows that area (`grapeAreaOrigin`), and otherwise at
 * the whole area's shared point and under its name (`wholeAreaOrigin`), so
 * every plain "California" wine is one place on the map. The wine's own point
 * is left as it is in the database. Each bottle carries its wine's place from
 * the country down (`placePath`), for browsing the Places list by rung.
 */
export function mapBottles(db: Db): MapBottle[] {
  const grapeSources = listLatestGrapeSources(db);
  return listLog(db).map(({ bottle, wine }) => {
    const area = grapeAreaOrigin(wine, grapeSources.get(wine.id)) ?? wholeAreaOrigin(wine);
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
      path: placePath(wine),
      inCellar: bottle.status === "in_cellar",
    };
  });
}
