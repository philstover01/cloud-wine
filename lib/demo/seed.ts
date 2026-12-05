import {
  type Db,
  addBottle,
  addResearch,
  createWine,
  listBottles,
  listWines,
  setBottlePlace,
  transaction,
} from "@/lib/db";
import { createDemoMember } from "@/lib/auth/demo";
import { setOwnDates } from "@/lib/research/override";
import { SECTION_EXAMPLES, sectionPlaces } from "@/lib/cabinet/layout";
import { addCabinet, addSection, cabinetLayout } from "@/lib/cabinet/places";
import { demoCellar } from "./cellar";

export { isDemoMode } from "./mode";

export type DemoSeed =
  | { seeded: true; wines: number; bottlesInCellar: number; bottlesDrunk: number }
  /** The database already holds wines or bottles, so nothing was written. */
  | { seeded: false };

const HOUR = 60 * 60 * 1000;
const at = (date: Date) => () => date;

/**
 * Fills an empty database with the sample cellar as it stands on `today`.
 * All or nothing, and only ever into an empty database: a cellar that already
 * has a wine or a bottle in it is left exactly as it is.
 *
 * The research is written straight in (it is part of the sample), so nothing
 * is queued and no provider is asked. The same day gives the same rows.
 *
 * With the cellar goes the demo's member, "Demo", and the one device that
 * lets a browser on this machine in without pairing (lib/auth/demo.ts). They
 * are written here and nowhere else, so a database the seed left alone has
 * neither.
 */
export function seedDemoCellar(db: Db, today: Date = new Date()): DemoSeed {
  return transaction(db, (tx): DemoSeed => {
    if (listWines(tx).length > 0 || listBottles(tx).length > 0) return { seeded: false };

    createDemoMember(tx, at(today));

    const cellar = demoCellar(today);
    let bottlesInCellar = 0;
    let bottlesDrunk = 0;

    for (const sample of cellar) {
      const wine = createWine(tx, sample.wine, at(sample.addedAt));
      const addedAt = sample.addedAt.toISOString();

      // The bottles drunk went in first, as the oldest bottle is the one opened.
      for (const bottle of sample.drunk) {
        addBottle(tx, {
          wineId: wine.id,
          status: "consumed",
          addedAt,
          consumedAt: bottle.consumedAt.toISOString(),
          rating: bottle.rating,
          note: bottle.note,
        });
        bottlesDrunk++;
      }
      for (let i = 0; i < sample.bottlesInCellar; i++) {
        addBottle(tx, { wineId: wine.id, addedAt, paidCents: sample.paidCents });
        bottlesInCellar++;
      }

      // Researched an hour after it was added; own dates a day after that.
      const researchedAt = new Date(sample.addedAt.getTime() + HOUR);
      addResearch(tx, { wineId: wine.id, ...sample.research }, at(researchedAt));
      if (sample.ownDrinkBy !== null) {
        const set = setOwnDates(
          tx,
          wine.id,
          { drinkBy: sample.ownDrinkBy },
          { clock: at(new Date(researchedAt.getTime() + 24 * HOUR)) },
        );
        if (!set.ok) throw new Error(`The sample's own drink-by year for ${wine.producer} does not fit its window.`);
      }
    }

    seedDemoCabinet(tx, today);

    return { seeded: true, wines: cellar.length, bottlesInCellar, bottlesDrunk };
  });
}

/**
 * The sample cabinet: two peg racks, the cellar's bottles loaded into the left
 * one in the order a person fills it (a wine's bottles one behind the other),
 * and the last wine left with no place noted, as happens before everything is
 * put away.
 */
function seedDemoCabinet(tx: Db, today: Date) {
  const cabinet = addCabinet(tx, "Wine cabinet", at(today));
  const peg = SECTION_EXAMPLES[0].rows;
  addSection(tx, cabinet.id, "Left rack", peg, at(today));
  addSection(tx, cabinet.id, "Right rack", peg, at(today));
  const left = cabinetLayout(tx)[0].sections[0];
  const places = sectionPlaces(left);
  const inCellar = listBottles(tx, { status: "in_cellar" });
  const lastWine = inCellar.at(-1)?.wineId;
  inCellar
    .filter((bottle) => bottle.wineId !== lastWine)
    .forEach((bottle, index) => {
      const place = places[index];
      if (place) setBottlePlace(tx, bottle.id, place, at(today));
    });
}
