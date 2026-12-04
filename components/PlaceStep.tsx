"use client";

import { useEffect, useState } from "react";
import { PICKER_QUIET, PlacePicker, sendToPlace } from "@/components/PlacePicker";
import { type CabinetPicture, type Position, nextFreePlace } from "@/lib/cabinet/layout";

type PlaceStepProps = {
  /** The bottles just added, in the order they were added. */
  bottles: { bottleId: number; wineId: number; label?: string }[];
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
 * the first opens on the same shelf, next slot. Skipping is always one tap;
 * the place can be set later from the wine page.
 */
export function PlaceStep({ bottles, readPicture = fetchPicture }: PlaceStepProps) {
  const [picture, setPicture] = useState<CabinetPicture | null>(null);
  const [index, setIndex] = useState(0);
  const [last, setLast] = useState<Position | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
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
  const section = last
    ? picture.cabinets.flatMap((cabinet) => cabinet.sections).find((one) => one.rows.some((row) => row.id === last.rowId))
    : undefined;
  const next = section && last ? nextFreePlace(section, last, picture.placed) : null;

  async function choose(position: Position) {
    if (!current) return;
    setBusy(true);
    setProblem(null);
    try {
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
            {several ? `Bottle ${index + 1} of ${bottles.length}${current.label ? `: ${current.label}` : ""}. ` : ""}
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
            {problem}
          </p>
        </>
      ) : (
        done.length === 0 && <p className="text-sm text-ink/80">No place noted. You can set it later from the wine page.</p>
      )}
    </section>
  );
}
