"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { type FormValues, toPayload } from "@/components/WineFields";
import { type ExistingChoice, type Unplaced, type UnplacedWine, existingWords, newWords } from "@/lib/cabinet/unplaced";
import { parseWineDetails } from "@/lib/wines/details";
import type { WineIdentity } from "@/lib/wines/identity";

/** The wine a form describes, once its details are complete enough to say. */
export function identityOf(values: FormValues): WineIdentity | null {
  const parsed = parseWineDetails(toPayload(values));
  return parsed.ok ? parsed.wine : null;
}

/**
 * The bottles in the cellar with no place yet, read when the screen opens so
 * the choice is on it before anything is saved. `known` is false until they
 * have been read; `load` reads them again (and answers null when it cannot).
 */
export function useUnplaced() {
  const [wines, setWines] = useState<UnplacedWine[] | null>(null);
  const load = useCallback(async (): Promise<UnplacedWine[] | null> => {
    try {
      const response = await fetch("/api/cabinet/unplaced");
      const read = response.ok ? ((await response.json()) as Partial<Unplaced> | null) : null;
      if (!Array.isArray(read?.wines)) return null;
      setWines(read.wines);
      return read.wines;
    } catch {
      return null;
    }
  }, []);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (live) void load();
    });
    return () => {
      live = false;
    };
  }, [load]);
  return { wines: wines ?? NONE, known: wines !== null, load };
}
const NONE: UnplacedWine[] = [];

type AlreadyInCellarProps = {
  /** How many bottles of this wine are in the cellar with no place. */
  offer: number;
  /** How many bottles are being added. */
  count: number;
  choice: ExistingChoice;
  onChange: (choice: ExistingChoice) => void;
};

/**
 * Asked when the wine in hand has bottles in the cellar with no place: is this
 * one of those, or a new one? It is taken to be one of those until the person
 * says otherwise, so loading the cabinet never counts a bottle twice.
 */
export function AlreadyInCellar({ offer, count, choice, onChange }: AlreadyInCellarProps) {
  const name = useId();
  if (offer === 0) return null;
  const option = (value: ExistingChoice, words: string) => (
    <label className="flex min-h-11 items-center gap-3 text-base text-ink">
      <input type="radio" name={name} value={value} checked={choice === value} onChange={() => onChange(value)} className="h-5 w-5 shrink-0 accent-burgundy" />
      {words}
    </label>
  );
  return (
    <fieldset className="flex min-w-0 flex-col rounded-card border border-sky bg-white px-3 pb-1 text-left">
      <legend className="px-1 text-sm font-semibold text-ink">{count === 1 ? "Which bottle is this?" : "Which bottles are these?"}</legend>
      {option("existing", existingWords(offer, count))}
      {option("new", newWords(count))}
    </fieldset>
  );
}
