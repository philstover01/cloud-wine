"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeading } from "@/components/PageHeading";
import { sectionsOf, sendToPlace } from "@/components/PlacePicker";
import { RackPlaces } from "@/components/RackPicture";
import type { CabinetPicture, Position } from "@/lib/cabinet/layout";
import { type UnplacedWine, unplacedTotal, unplacedWords } from "@/lib/cabinet/unplaced";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const QUIET = `flex min-h-11 items-center text-sm text-sky underline underline-offset-2 disabled:opacity-60 ${FOCUS}`;
const DID_NOT_SAVE = "That did not save. Try again.";

type Placed = { bottleId: number; words: string };

/** Puts a bottle in the place that was tapped, at once, and offers to undo it. The page then reads the cabinet again. */
export function usePlacing() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(work: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    try {
      await work();
      router.refresh();
      return true;
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : DID_NOT_SAVE);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const place = (bottle: { bottleId: number; wine: string }, position: Position) =>
    run(async () => {
      setPlaced(null);
      const address = await sendToPlace(bottle.bottleId, position);
      setPlaced({ bottleId: bottle.bottleId, words: `${bottle.wine} is in ${address}.` });
    });

  const undo = () =>
    run(async () => {
      if (!placed) return;
      const response = await fetch(`/api/bottles/${placed.bottleId}/place`, { method: "DELETE" });
      if (!response.ok) throw new Error(DID_NOT_SAVE);
      setPlaced(null);
      setNotice("Taken out of its place. It is still in the cellar.");
    });

  return { busy, placed, notice, place, undo };
}

/** What was just placed, with Undo. Stays at the bottom of the screen, near the thumb. */
export function PlacedNotice({ placing }: { placing: ReturnType<typeof usePlacing> }) {
  const { placed, notice, busy, undo } = placing;
  return (
    <div role="status" className="sticky bottom-0 z-10 empty:hidden">
      {(placed || notice) && (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-card border border-sky bg-white px-3 py-1">
          <p className="min-w-0 py-2 text-sm text-ink">{notice ?? placed?.words}</p>
          {placed && (
            <button type="button" disabled={busy} onClick={() => void undo()} className={`${QUIET} shrink-0 font-medium`}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type UnplacedBottlesProps = { picture: CabinetPicture; wines: UnplacedWine[] };

/**
 * The bottles in the cellar with no place yet, by wine. Tap a bottle, then a
 * free place in the rack: two taps, and it is there.
 */
export function UnplacedBottles({ picture, wines }: UnplacedBottlesProps) {
  const placing = usePlacing();
  const sections = sectionsOf(picture);
  const [picked, setPicked] = useState<number | null>(null);
  const [sectionId, setSectionId] = useState<number | null>(null);
  const wine = wines.find((one) => one.bottles.some((bottle) => bottle.bottleId === picked));
  // The leftmost rack, until one is chosen.
  const current = sections.find(({ section }) => section.id === sectionId) ?? sections[0];

  if (wine && picked !== null && current) {
    return (
      <section className="flex flex-col gap-3">
        <PageHeading>Tap its place</PageHeading>
        <div className="flex items-center justify-between gap-3 rounded-card border border-mist bg-white px-3 py-1">
          <p className="min-w-0 text-base font-medium text-ink">{wine.wine}</p>
          <button type="button" onClick={() => setPicked(null)} className={`${QUIET} shrink-0`}>
            Another bottle
          </button>
        </div>
        {sections.length > 1 && (
          <div role="tablist" aria-label="Racks" className="flex gap-2 overflow-x-auto pb-1">
            {sections.map(({ section, cabinet }) => {
              const chosen = section.id === current.section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  role="tab"
                  aria-selected={chosen}
                  onClick={() => setSectionId(section.id)}
                  className={`min-h-11 shrink-0 rounded-full border px-3 text-sm font-medium ${FOCUS} ${
                    chosen ? "border-sky bg-sky text-white" : "border-mist bg-white text-ink"
                  }`}
                >
                  {cabinet ? `${cabinet} · ${section.name}` : section.name}
                </button>
              );
            })}
          </div>
        )}
        <p className="text-sm text-ink/80">Each side runs front to back. A solid dot holds a bottle; tap an open one.</p>
        <RackPlaces
          section={current.section}
          occupants={picture.placed}
          busy={placing.busy}
          onPick={async (place) => {
            if (await placing.place({ bottleId: picked, wine: wine.wine }, place)) {
              // The next bottle most likely goes in the same rack.
              setSectionId(current.section.id);
              setPicked(null);
              window.scrollTo?.(0, 0);
            }
          }}
        />
        <PlacedNotice placing={placing} />
      </section>
    );
  }

  const total = unplacedTotal(wines);
  return (
    <section className="flex flex-col gap-3">
      <PageHeading>{total === 0 ? "Every bottle has a place" : unplacedWords(total)}</PageHeading>
      {total > 0 && <p className="text-base text-ink/80">Tap a bottle, then its place in the rack.</p>}
      <PlacedNotice placing={placing} />
      <ul aria-label="Not placed yet" className="flex flex-col gap-2">
        {wines.map((one) => (
          <li key={one.wineId} className="rounded-card border border-mist bg-white px-3 py-1">
            <h2 className="pt-2 text-base font-medium text-ink">{one.wine}</h2>
            <ul className="flex flex-col">
              {one.bottles.map((bottle, index) => (
                <li key={bottle.bottleId} className="border-b border-mist last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setPicked(bottle.bottleId)}
                    className={`flex min-h-12 w-full items-center justify-between gap-2 text-left text-sm text-ink active:bg-mist/30 ${FOCUS}`}
                  >
                    <span>
                      <span className="sr-only">{one.wine}, </span>
                      {one.bottles.length > 1 ? `Bottle ${index + 1}` : "1 bottle"}
                      {bottle.addedDay && <span className="text-ink/80">, added {bottle.addedDay}</span>}
                    </span>
                    <span className="shrink-0 text-sky underline underline-offset-2">Choose a place</span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Link href="/cabinet" className={`${QUIET} self-start`}>
        See the cabinet
      </Link>
    </section>
  );
}
