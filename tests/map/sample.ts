import type { MapBottle } from "@/lib/map/pins";

/** One bottle for the map. Original sample data; not real producers. */
export function bottle(changes: Partial<MapBottle> = {}): MapBottle {
  return {
    wineId: 1,
    producer: "Halden Brook",
    name: "Estate Red",
    vintage: 2020,
    appellation: null,
    region: null,
    country: null,
    lat: null,
    lng: null,
    inCellar: true,
    ...changes,
  };
}

const BAROLO = { appellation: "Barolo", region: "Piedmont", country: "Italy", lat: 44.61, lng: 7.94 };
const BARBARESCO = { appellation: "Barbaresco", region: "Piedmont", country: "Italy", lat: 44.73, lng: 8.08 };
const SANCERRE = { appellation: "Sancerre", region: "Loire", country: "France", lat: 47.33, lng: 2.84 };
const BAROSSA = { region: "Barossa Valley", country: "Australia", lat: -34.53, lng: 138.95 };

const ventolera = { wineId: 1, producer: "Cascina Ventolera", name: "Barolo", vintage: 2016, ...BAROLO };
const bricco = { wineId: 2, producer: "Cascina Ventolera", name: "Barolo Bricco", vintage: 2015, ...BAROLO };
const altavia = { wineId: 3, producer: "Podere Altavia", name: "Riserva", vintage: 2018, ...BARBARESCO };
const alouettes = { wineId: 4, producer: "Clos des Alouettes", name: "Sancerre", vintage: 2022, ...SANCERRE };
const tarn = { wineId: 5, producer: "Tarn Hollow", name: "Old Vine Grenache", vintage: 2014, ...BAROSSA };
const nowhere = { wineId: 6, producer: "Bodega Sin Lugar", name: "Tinto", vintage: 2018 };

/**
 * A small history with a bit of everything: two wines of one appellation, a
 * neighbouring appellation, a wine with only drunk bottles, a far-away region
 * and a wine with no place. Ten bottles, seven of them in the cellar.
 */
export const SAMPLE_BOTTLES: MapBottle[] = [
  bottle(ventolera),
  bottle(ventolera),
  bottle({ ...ventolera, inCellar: false }),
  bottle(bricco),
  bottle(altavia),
  bottle(altavia),
  bottle({ ...alouettes, inCellar: false }),
  bottle(tarn),
  bottle({ ...tarn, inCellar: false }),
  bottle(nowhere),
];
