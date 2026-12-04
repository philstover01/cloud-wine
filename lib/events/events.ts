import { dayKey, middayOf } from "@/lib/cellar/consumed-details";
import {
  type Clock,
  type Db,
  createEvent,
  deleteEvent,
  getBottle,
  getEvent,
  getWine,
  listBottles,
  listCellar,
  listEventLinks,
  listEvents,
  listLog,
  setEventBottles,
  systemClock,
  transaction,
  updateBottle,
  updateEvent,
} from "@/lib/db";
import { describeWine } from "@/lib/wines/describe";
import type { EventDetails } from "./details";

/**
 * Events: a dinner or an evening, its day, and the bottles opened at it. A
 * bottle is opened once, so it belongs to one event at most, and only a
 * bottle that has been drunk can belong to one. Checks on what a person types
 * are in `details.ts`.
 */

/** A bottle opened at an event, as the screens show it. */
export type EventBottle = {
  bottleId: number;
  wineId: number;
  /** "Tarn Hollow Old Vine Grenache 2014". */
  wine: string;
  /** "November 20, 2026": the day the bottle was marked as drunk. */
  drunkDay: string;
  /** 1 to 5, when the bottle was rated. */
  rating: number | null;
};

/** One event with everything opened at it. */
export type EventView = {
  id: number;
  name: string;
  /** "2026-11-26". */
  date: string;
  /** "November 26, 2026". */
  day: string;
  note: string | null;
  bottles: EventBottle[];
};

/** One line of the list of events. */
export type EventSummary = { id: number; name: string; date: string; day: string; bottles: number };

/** A wine with bottles in the cellar that could be opened at an event. */
export type CellarChoice = { wineId: number; wine: string; bottles: number };

/** What the event form offers: drunk bottles not yet in any event (latest first), and wines in the cellar (A to Z). */
export type EventChoices = { drunk: EventBottle[]; cellar: CellarChoice[] };

export type SavedEvent = { ok: true; event: EventView } | { ok: false; reason: "not-found" } | { ok: false; reason: "bottles"; error: string };

/** How many drunk bottles the form offers; the most recently drunk come first. */
export const DRUNK_CHOICES = 50;

const DAY = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" });
/** "November 26, 2026" for a calendar date ("2026-11-26"); empty when it cannot be read. */
export function eventDay(date: string): string {
  const midday = middayOf(date);
  return midday ? DAY.format(midday) : "";
}
function dayOf(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? DAY.format(date) : "";
}

const GONE = "One of those bottles is no longer marked as opened. Look at the list again.";
const TAKEN = "One of those bottles already belongs to another event.";

/** Checks the bottles, marks the ones from the cellar as drunk, and returns every bottle of the event. Runs inside a transaction. */
function settleBottles(tx: Db, details: EventDetails, eventId: number | null, clock: Clock): number[] | string {
  const elsewhere = new Set(listEventLinks(tx).filter((link) => link.event.id !== eventId).map((link) => link.bottle.id));
  for (const id of details.bottleIds) {
    if (getBottle(tx, id)?.status !== "consumed") return GONE;
    if (elsewhere.has(id)) return TAKEN;
  }

  // Nothing is written until every wine is known to have enough bottles.
  const taken: number[] = [];
  for (const { wineId, bottles } of details.open) {
    const wine = getWine(tx, wineId);
    const inCellar = listBottles(tx, { wineId, status: "in_cellar" });
    if (!wine || inCellar.length < bottles) {
      return wine
        ? `There ${inCellar.length === 1 ? "is only 1 bottle" : `are only ${inCellar.length} bottles`} of ${describeWine(wine)} in the cellar.`
        : "One of those wines is no longer on the list.";
    }
    // Bottles of a wine are alike; the ones longest in the cellar go first.
    taken.push(...inCellar.slice(0, bottles).map((bottle) => bottle.id));
  }

  // Today's event: drunk now. An earlier day: midday on that day, as when a day is set by hand.
  const now = clock();
  const consumedAt = (details.date === dayKey(now) ? now : (middayOf(details.date) ?? now)).toISOString();
  for (const id of taken) updateBottle(tx, id, { status: "consumed", consumedAt });
  return [...details.bottleIds, ...taken];
}

/** Saves a new event. Bottles named from the cellar are marked as drunk on its day. */
export function saveEvent(db: Db, details: EventDetails, clock: Clock = systemClock): SavedEvent {
  return transaction(db, (tx): SavedEvent => {
    const bottleIds = settleBottles(tx, details, null, clock);
    if (typeof bottleIds === "string") return { ok: false, reason: "bottles", error: bottleIds };
    const event = createEvent(tx, { name: details.name, date: details.date, note: details.note }, clock);
    setEventBottles(tx, event.id, bottleIds);
    return { ok: true, event: eventView(tx, event.id)! };
  });
}

/**
 * Changes an event: its name, day, note and bottles. `bottleIds` is every
 * bottle that stays or joins; one left out leaves the event but stays drunk.
 * Changing the day does not move the day its bottles were drunk.
 */
export function changeEvent(db: Db, id: number, details: EventDetails, clock: Clock = systemClock): SavedEvent {
  return transaction(db, (tx): SavedEvent => {
    if (!getEvent(tx, id)) return { ok: false, reason: "not-found" };
    const bottleIds = settleBottles(tx, details, id, clock);
    if (typeof bottleIds === "string") return { ok: false, reason: "bottles", error: bottleIds };
    updateEvent(tx, id, { name: details.name, date: details.date, note: details.note });
    setEventBottles(tx, id, bottleIds);
    return { ok: true, event: eventView(tx, id)! };
  });
}

/** Deletes an event. Its bottles stay drunk; they just no longer belong to it. False when there is no such event. */
export function removeEvent(db: Db, id: number): boolean {
  return deleteEvent(db, id);
}

/** Undefined when there is no such event. */
export function eventView(db: Db, id: number): EventView | undefined {
  const event = getEvent(db, id);
  if (!event) return undefined;
  const bottles = listEventLinks(db, { eventId: id }).map(({ bottle }): EventBottle => {
    const wine = getWine(db, bottle.wineId)!;
    return { bottleId: bottle.id, wineId: wine.id, wine: describeWine(wine), drunkDay: dayOf(bottle.consumedAt), rating: bottle.rating };
  });
  bottles.sort((a, b) => a.wine.localeCompare(b.wine, "en", { sensitivity: "base" }) || a.bottleId - b.bottleId);
  return { id: event.id, name: event.name, date: event.date, day: eventDay(event.date), note: event.note?.trim() || null, bottles };
}

/** Every event, the latest first, with how many bottles were opened. */
export function eventList(db: Db): EventSummary[] {
  const counts = new Map<number, number>();
  for (const { event } of listEventLinks(db)) counts.set(event.id, (counts.get(event.id) ?? 0) + 1);
  return listEvents(db).map((event) => ({
    id: event.id,
    name: event.name,
    date: event.date,
    day: eventDay(event.date),
    bottles: counts.get(event.id) ?? 0,
  }));
}

/** What can be added to an event: drunk bottles that belong to none yet, and wines in the cellar. */
export function eventChoices(db: Db): EventChoices {
  const inAnEvent = new Set(listEventLinks(db).map((link) => link.bottle.id));
  const drunk = listLog(db)
    .filter(({ bottle }) => bottle.status === "consumed" && !inAnEvent.has(bottle.id))
    .sort((a, b) => (b.bottle.consumedAt ?? "").localeCompare(a.bottle.consumedAt ?? "") || b.bottle.id - a.bottle.id)
    .slice(0, DRUNK_CHOICES)
    .map(({ bottle, wine }): EventBottle => ({
      bottleId: bottle.id,
      wineId: wine.id,
      wine: describeWine(wine),
      drunkDay: dayOf(bottle.consumedAt),
      rating: bottle.rating,
    }));
  const cellar = listCellar(db)
    .map(({ wine, bottles }): CellarChoice => ({ wineId: wine.id, wine: describeWine(wine), bottles }))
    .sort((a, b) => a.wine.localeCompare(b.wine, "en", { sensitivity: "base" }) || a.wineId - b.wineId);
  return { drunk, cellar };
}
