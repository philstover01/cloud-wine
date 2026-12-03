import { and, asc, desc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type Bottle, type CellarEvent, bottles, eventBottles, events } from "../schema";

export type EventInput = {
  name: string;
  /** Calendar date, YYYY-MM-DD. */
  date: string;
  note?: string | null;
};

export function createEvent(db: Db, input: EventInput, clock: Clock = systemClock): CellarEvent {
  return db
    .insert(events)
    .values({ ...input, createdAt: timestamp(clock) })
    .returning()
    .get();
}

export function getEvent(db: Db, id: number): CellarEvent | undefined {
  return db.select().from(events).where(eq(events.id, id)).get();
}

/** Events, most recent date first. */
export function listEvents(db: Db): CellarEvent[] {
  return db.select().from(events).orderBy(desc(events.date), desc(events.id)).all();
}

export function updateEvent(db: Db, id: number, changes: Partial<EventInput>): CellarEvent | undefined {
  return db.update(events).set(changes).where(eq(events.id, id)).returning().get();
}

/** Replaces the set of bottles opened at an event. */
export function setEventBottles(db: Db, eventId: number, bottleIds: number[]): void {
  const unique = [...new Set(bottleIds)];
  db.transaction((tx) => {
    tx.delete(eventBottles).where(eq(eventBottles.eventId, eventId)).run();
    if (unique.length > 0) {
      tx.insert(eventBottles)
        .values(unique.map((bottleId) => ({ eventId, bottleId })))
        .run();
    }
  });
}

export function listEventBottles(db: Db, eventId: number): Bottle[] {
  return db
    .select({ bottle: bottles })
    .from(eventBottles)
    .innerJoin(bottles, eq(eventBottles.bottleId, bottles.id))
    .where(eq(eventBottles.eventId, eventId))
    .orderBy(asc(bottles.id))
    .all()
    .map((row) => row.bottle);
}

/** Removes an event. The bottles opened at it stay as they are. */
export function deleteEvent(db: Db, id: number): boolean {
  return db.delete(events).where(eq(events.id, id)).returning({ id: events.id }).all().length > 0;
}

/** A bottle opened at an event. */
export type EventLink = { event: CellarEvent; bottle: Bottle };

/**
 * Which bottles were opened at which events: all of them, or those of one
 * event or one wine. Newest event first, then bottles in the order they were
 * logged. One query.
 */
export function listEventLinks(db: Db, filter: { eventId?: number; wineId?: number } = {}): EventLink[] {
  const conditions = [
    filter.eventId === undefined ? undefined : eq(eventBottles.eventId, filter.eventId),
    filter.wineId === undefined ? undefined : eq(bottles.wineId, filter.wineId),
  ];
  return db
    .select({ event: events, bottle: bottles })
    .from(eventBottles)
    .innerJoin(events, eq(eventBottles.eventId, events.id))
    .innerJoin(bottles, eq(eventBottles.bottleId, bottles.id))
    .where(and(...conditions))
    .orderBy(desc(events.date), desc(events.id), asc(bottles.id))
    .all();
}

/** Takes a bottle out of every event it was opened at (it went back in the cellar). */
export function removeBottleFromEvents(db: Db, bottleId: number): void {
  db.delete(eventBottles).where(eq(eventBottles.bottleId, bottleId)).run();
}
