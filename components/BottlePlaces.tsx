"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PICKER_QUIET, PlacePicker, sendToPlace, useCabinetPicture } from "@/components/PlacePicker";
import type { Position } from "@/lib/cabinet/layout";

/** One bottle in the cellar and where it sits, if noted. */
export type BottleSpotView = { id: number; place: { position: Position; address: string } | null };

type BottlePlacesProps = {
  wineId: number;
  /** The wine's bottles in the cellar, oldest first. */
  bottles: BottleSpotView[];
  /** False until the household has set up a cabinet. */
  hasCabinet: boolean;
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const SMALL = `flex min-h-11 items-center px-1 text-sm text-sky underline underline-offset-2 disabled:opacity-60 ${FOCUS}`;

/**
 * "Where they are" on the wine page: each bottle in the cellar with its place
 * in the cabinet, a way to set or move it, and "find this bottle" in the
 * cabinet view. Left out when there are no bottles in the cellar.
 */
export function BottlePlaces({ wineId, bottles, hasCabinet }: BottlePlacesProps) {
  const router = useRouter();
  const [picking, setPicking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { picture, failed, reload } = useCabinetPicture(null, picking !== null);

  if (bottles.length === 0) return null;

  if (!hasCabinet) {
    return (
      <section aria-labelledby="where-heading" className="flex flex-col gap-1 rounded-card border border-mist bg-white p-4 text-left">
        <h2 id="where-heading" className="text-lg font-semibold text-burgundy">
          Where they are
        </h2>
        <p className="text-sm text-ink/80">Set up your cabinet once, and each bottle can have its place.</p>
        <Link href="/cabinet/setup" className={`${PICKER_QUIET} self-start`}>
          Set up the cabinet
        </Link>
      </section>
    );
  }

  async function act(work: () => Promise<string>) {
    setBusy(true);
    setNotice(null);
    try {
      setNotice(await work());
      setPicking(null);
      reload();
      router.refresh();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "That did not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const free = (id: number) =>
    act(async () => {
      const response = await fetch(`/api/bottles/${id}/place`, { method: "DELETE" });
      if (!response.ok) throw new Error("That did not save. Try again.");
      return "Taken out of its place. It is still in the cellar.";
    });

  const placed = bottles.filter((bottle) => bottle.place).length;

  return (
    <section aria-labelledby="where-heading" className="flex flex-col gap-2 rounded-card border border-mist bg-white p-4 text-left">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="where-heading" className="text-lg font-semibold text-burgundy">
          Where they are
        </h2>
        {placed > 0 && (
          <Link href={`/cabinet?wine=${wineId}`} className={SMALL}>
            Find in the cabinet
          </Link>
        )}
      </div>
      <ul className="flex flex-col">
        {bottles.map((bottle, index) => (
          <li key={bottle.id} className="flex flex-col border-b border-mist py-1 last:border-b-0">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 text-base text-ink">
                <span className="sr-only">Bottle {index + 1}: </span>
                {bottle.place ? bottle.place.address : <span className="text-ink/70">Not placed yet</span>}
              </span>
              <span className="flex shrink-0 gap-1">
                <button type="button" disabled={busy} onClick={() => setPicking(picking === bottle.id ? null : bottle.id)} className={SMALL}>
                  {bottle.place ? "Move " : "Choose a place "}
                  <span className="sr-only">for bottle {index + 1}</span>
                </button>
                {bottle.place && (
                  <button type="button" disabled={busy} onClick={() => free(bottle.id)} className={SMALL}>
                    Clear <span className="sr-only">the place of bottle {index + 1}</span>
                  </button>
                )}
              </span>
            </div>
            {picking === bottle.id && (
              <div className="pt-2">
                {picture ? (
                  <PlacePicker
                    picture={picture}
                    bottleId={bottle.id}
                    wineId={wineId}
                    start={bottle.place?.position ?? null}
                    busy={busy}
                    onChoose={(position) => act(async () => `Now in ${await sendToPlace(bottle.id, position)}.`)}
                    onCancel={() => setPicking(null)}
                    cancelLabel="Cancel"
                  />
                ) : (
                  <p role="status" className="text-sm text-ink/80">
                    {failed ? "The cabinet could not be read. Try again." : "Opening the cabinet…"}
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p role="status" className="text-sm font-medium text-ink empty:hidden">
        {notice}
      </p>
    </section>
  );
}
