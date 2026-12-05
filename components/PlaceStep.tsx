"use client";

import { useEffect, useState } from "react";
import { PICKER_QUIET, PlacePicker, sendRunToPlaces, sendToPlace } from "@/components/PlacePicker";
import { type CabinetPicture, type Position, nextFreePlace, runStopWords } from "@/lib/cabinet/layout";

type PlaceStepProps = {
  /**
   * The bottles just added, in the order they were added. Bottles side by side
   * with the same `group` were added together (several from one photo, or a
   * count typed in): the place chosen for the first is where they start, and
   * the rest follow in loading order.
   */
  bottles: { bottleId: number; wineId: number; label?: string; group?: string }[];
  /** Replaced in tests. */
  readPicture?: () => Promise<CabinetPicture | null>;
};

async function fetchPicture(): Promise<CabinetPicture | null> {
  try {
    const response = await fetch("/api/cabinet");
    return response.ok ? ((await response.json()) as CabinetPicture) : null;
  } catch {
    return null;
  }
}

const hasRacks = (picture: CabinetPicture | null) => Boolean(picture?.cabinets.some((cabinet) => cabinet.sections.length > 0));

/**
 * "Where is it?" after a bottle is added: an optional step, shown only once
 * the household has set up a cabinet. With several bottles, each one after
 * the first opens on the same shelf, next slot, and bottles added together
 * take consecutive places from the one chosen. Skipping is always one tap;
 * the place can be set later from the wine page.
 */
export function PlaceStep({ bottles, readPicture = fetchPicture }: PlaceStepProps) {
  const [picture, setPicture] = useState<CabinetPicture | null>(null);
  const [index, setIndex] = useState(0);
  const [last, setLast] = useState<Position | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  // Why a run of bottles stopped short of the last one, so the rest are placed by hand.
  const [shortRun, setShortRun] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);

  useEffect(() => {
    let live = true;
    void readPicture().then((read) => live && setPicture(read));
    return () => {
      live = false;
    };
  }, [readPicture]);

  if (!picture || !hasRacks(picture) || bottles.length === 0) return null;

  const current = stopped ? undefined : bottles[index];
  const several = bottles.length > 1;
  // The bottles that go together from here: the current one and the ones after it in its group.
  const run: typeof bottles = [];
  if (current) {
    for (const bottle of bottles.slice(index)) {
      if (current.group === undefined || bottle.group !== current.group || bottle.wineId !== current.wineId) break;
      run.push(bottle);
    }
    if (run.length === 0) run.push(current);
  }
  const section = last
    ? picture.cabinets.flatMap((cabinet) => cabinet.sections).find((one) => one.rows.some((row) => row.id === last.rowId))
    : undefined;
  const next = section && last ? nextFreePlace(section, last, picture.placed) : null;

  async function choose(position: Position) {
    if (!current) return;
    setBusy(true);
    setProblem(null);
    setShortRun(null);
    try {
      if (run.length > 1) {
        const result = await sendRunToPlaces(
          run.map((bottle) => bottle.bottleId),
          position,
        );
        setDone((all) => [...all, ...result.placed.map((one) => one.address)]);
        const end = result.placed.at(-1);
        if (end) setLast(end.position);
        if (result.stopped) setShortRun(runStopWords(result.placed.length, run.length - result.placed.length, result.stopped, result.rowNumber));
        setPicture((await readPicture()) ?? picture);
        setIndex((at) => at + result.placed.length);
        return;
      }
      const address = await sendToPlace(current.bottleId, position);
      setDone((all) => [...all, address]);
      setLast(position);
      setPicture((await readPicture()) ?? picture);
      setIndex((at) => at + 1);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "That did not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="place-step" className="flex flex-col gap-2 rounded-card border border-mist bg-white p-3 text-left">
      <h2 id="place-step" className="text-lg font-semibold text-burgundy">
        {several ? "Where are they?" : "Where is it?"}
      </h2>
      {done.length > 0 && (
        <ul aria-label="Placed" className="flex flex-col text-sm text-ink">
          {done.map((address, at) => (
            <li key={`${address}-${at}`}>{several ? `Bottle ${at + 1}: ${address}` : `In ${address}.`}</li>
          ))}
        </ul>
      )}
      {current ? (
        <>
          <p className="text-sm text-ink/80">
            {run.length > 1
              ? `${run.length === bottles.length ? `All ${run.length}` : `Bottles ${index + 1} to ${index + run.length} of ${bottles.length}`}${current.label ? `: ${current.label}` : ""}. Pick where the first one goes; the others follow in order. `
              : several
                ? `Bottle ${index + 1} of ${bottles.length}${current.label ? `: ${current.label}` : ""}. `
                : ""}
            Optional: you can set it later from the wine page.
          </p>
          <PlacePicker
            key={`${current.bottleId}-${done.length}`}
            picture={picture}
            bottleId={current.bottleId}
            wineId={current.wineId}
            start={next}
            startIsNext={next !== null}
            busy={busy}
            onChoose={(position) => void choose(position)}
            onCancel={() => setIndex((at) => at + 1)}
            cancelLabel={several ? "Skip this one" : "Skip"}
          />
          {several && index < bottles.length - 1 && (
            <button type="button" onClick={() => setStopped(true)} className={`${PICKER_QUIET} self-center`}>
              Skip the rest
            </button>
          )}
          <p role="status" className="text-sm font-medium text-burgundy empty:hidden">
            {problem ?? shortRun}
          </p>
        </>
      ) : (
        done.length === 0 && <p className="text-sm text-ink/80">No place noted. You can set it later from the wine page.</p>
      )}
    </section>
  );
}
