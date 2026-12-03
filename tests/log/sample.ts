import type { LogBottle, LogEntry } from "@/lib/log/log";

let nextId = 1;

/** One logged bottle. Original sample data; not real producers. */
export function entry(changes: Partial<LogEntry> = {}): LogEntry {
  const id = changes.bottleId ?? nextId++;
  return {
    bottleId: id,
    wineId: id,
    producer: "Halden Brook",
    name: "Estate Red",
    vintage: 2020,
    appellation: null,
    region: null,
    country: null,
    grapes: [],
    colour: "red",
    style: null,
    inCellar: true,
    addedAt: "2026-11-01T12:00:00.000Z",
    consumedAt: null,
    rating: null,
    note: null,
    ...changes,
  };
}

/** The same with its days in words, as the screen gets it. */
export function bottle(changes: Partial<LogBottle> = {}): LogBottle {
  return { ...entry(changes), addedDay: "November 1, 2026", drunkDay: "", event: null, ...changes };
}

/** A small log with a bit of everything. */
export const SAMPLE_LOG: LogEntry[] = [
  entry({ bottleId: 1, wineId: 1, producer: "Tarn Hollow", name: "Old Vine Grenache", vintage: 2014, region: "Barossa", country: "Australia", grapes: ["Grenache"], addedAt: "2026-10-01T12:00:00.000Z", inCellar: false, consumedAt: "2026-11-20T20:00:00.000Z", rating: 4, note: "Opened with the lamb." }),
  entry({ bottleId: 2, wineId: 2, producer: "Clos des Alouettes", name: "Sancerre", vintage: 2022, appellation: "Sancerre", region: "Loire", country: "France", grapes: ["Sauvignon Blanc"], colour: "white", addedAt: "2026-10-05T12:00:00.000Z" }),
  entry({ bottleId: 3, wineId: 2, producer: "Clos des Alouettes", name: "Sancerre", vintage: 2022, appellation: "Sancerre", region: "Loire", country: "France", grapes: ["Sauvignon Blanc"], colour: "white", addedAt: "2026-10-05T12:00:00.000Z", inCellar: false, consumedAt: "2026-10-30T19:00:00.000Z", rating: 5 }),
  entry({ bottleId: 4, wineId: 3, producer: "Mas de la Garrigue", name: "Rouge", vintage: 2021, appellation: "Côte-Rôtie", region: "Rhône", country: "France", grapes: ["Syrah", "Viognier"], addedAt: "2026-11-10T12:00:00.000Z" }),
  entry({ bottleId: 5, wineId: 4, producer: "Cave Lumière", name: "Brut", vintage: null, country: "France", colour: "white", style: "sparkling", addedAt: "2026-11-12T12:00:00.000Z", inCellar: false, consumedAt: "2026-11-28T21:00:00.000Z" }),
  entry({ bottleId: 6, wineId: 5, producer: "Quinta da Serra Alta", name: "Vintage", vintage: 2019, region: "Douro", country: "Portugal", style: "fortified", addedAt: "2026-11-15T12:00:00.000Z" }),
  entry({ bottleId: 7, wineId: 6, producer: "Bodega Sin Lugar", name: "Tinto", vintage: 2018, addedAt: "2026-09-01T12:00:00.000Z", inCellar: false, consumedAt: "2026-09-15T20:00:00.000Z", rating: 2 }),
];
