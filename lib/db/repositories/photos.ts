import { asc, eq } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type Photo, photos } from "../schema";

export type PhotoInput = {
  bottleId: number;
  /** Relative to DATA_DIR. */
  path: string;
};

export function addPhoto(db: Db, input: PhotoInput, clock: Clock = systemClock): Photo {
  return db
    .insert(photos)
    .values({ ...input, createdAt: timestamp(clock) })
    .returning()
    .get();
}

export function listPhotos(db: Db, bottleId: number): Photo[] {
  return db.select().from(photos).where(eq(photos.bottleId, bottleId)).orderBy(asc(photos.id)).all();
}

/** The photo record for a stored file, if a bottle has already claimed it. */
export function getPhotoByPath(db: Db, path: string): Photo | undefined {
  return db.select().from(photos).where(eq(photos.path, path)).orderBy(asc(photos.id)).get();
}

export function updatePhoto(db: Db, id: number, changes: Pick<PhotoInput, "path">): Photo | undefined {
  return db.update(photos).set(changes).where(eq(photos.id, id)).returning().get();
}

/** Every record of a stored file: one per bottle that shares the photo (several bottles from one photo). */
export function listPhotosByPath(db: Db, path: string): Photo[] {
  return db.select().from(photos).where(eq(photos.path, path)).orderBy(asc(photos.id)).all();
}
