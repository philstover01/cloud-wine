import { countOf } from "@/lib/cellar/list";
import { type WineIdentity, wineIdentityKey } from "@/lib/wines/identity";

/**
 * Bottles that are in the cellar with no place in the cabinet ("not placed
 * yet"), as plain data, and how a bottle being added is matched with them, so
 * loading the cabinet never counts a bottle twice. No database here, so the
 * screens can import it; reading them is `unplacedBottles` in `places.ts`.
 */

export type UnplacedBottle = {
  bottleId: number;
  /** "November 1, 2026"; empty when it cannot be read. */
  addedDay: string;
};

/** A wine with bottles that have no place, oldest bottle first. */
export type UnplacedWine = WineIdentity & {
  wineId: number;
  /** "Domaine Lambert Les Pierres 2019". */
  wine: string;
  bottles: UnplacedBottle[];
};

/** What `GET /api/cabinet/unplaced` answers. Without racks no bottle can have a place, so none is missing one. */
export type Unplaced = { hasRacks: boolean; wines: UnplacedWine[] };

export const unplacedTotal = (wines: readonly UnplacedWine[]): number => wines.reduce((sum, wine) => sum + wine.bottles.length, 0);

/** "3 bottles not placed yet". */
export const unplacedWords = (count: number): string => `${countOf(count, "bottle")} not placed yet`;

/** Is the bottle in hand one already in the cellar with no place, or a new one? */
export type ExistingChoice = "existing" | "new";

/** Bottles being added together: the wine as confirmed (null while its details are not complete), how many, and the choice made. */
export type Asked = { wine: WineIdentity | null; count: number; choice: ExistingChoice };

/** `offer`: how many of the wine are in the cellar with no place, still unclaimed. `use`: how many of those these bottles are. */
export type Allotted = { offer: number; use: number };

/**
 * Shares the bottles with no place among the ones being added, in order: each
 * takes from what the ones before it left. Bottles past those are new.
 */
export function allotUnplaced(unplaced: readonly UnplacedWine[], asked: readonly Asked[]): Allotted[] {
  const left = new Map(unplaced.map((wine) => [wineIdentityKey(wine), wine.bottles.length]));
  return asked.map(({ wine, count, choice }) => {
    const key = wine ? wineIdentityKey(wine) : null;
    const offer = key === null ? 0 : (left.get(key) ?? 0);
    const use = choice === "existing" ? Math.min(offer, count) : 0;
    if (key !== null && use > 0) left.set(key, offer - use);
    return { offer, use };
  });
}

/** The first choice, in words: "One of the 2 already in your cellar", or with a count, "1 already in your cellar, and 2 new". */
export function existingWords(offer: number, count: number): string {
  const use = Math.min(offer, count);
  if (count === 1) return offer === 1 ? "The one already in your cellar" : `One of the ${offer} already in your cellar`;
  if (use < count) return `${use} already in your cellar, and ${count - use} new`;
  return use === offer ? `The ${offer} already in your cellar` : `${use} of the ${offer} already in your cellar`;
}

/** The other choice: "No, a new bottle". */
export const newWords = (count: number): string => (count === 1 ? "No, a new bottle" : `No, ${count} new bottles`);

/** What the save button says once some of the bottles are ones already here. */
export function saveWords(total: number, use: number): string {
  if (use === 0) return total === 1 ? "Add 1 bottle to the cellar" : `Add ${total} bottles to the cellar`;
  if (use === total) return use === 1 ? "Use the bottle already here" : `Use the ${use} bottles already here`;
  return `Add ${countOf(total - use, "bottle")}, use ${use} already here`;
}
