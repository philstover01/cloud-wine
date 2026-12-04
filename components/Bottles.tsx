"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Field, INPUT } from "@/components/WineFields";
import type { ConsumedErrors } from "@/lib/cellar/consumed-details";
import { MAX_NOTE_LENGTH } from "@/lib/cellar/consumed-details";
import { countOf } from "@/lib/cellar/list";

/** One bottle as the card shows it. Days are put into words on the server, so every phone reads the same. */
export type BottleView = {
  id: number;
  inCellar: boolean;
  /** "November 1, 2026". */
  addedDay: string;
  /** "November 20, 2026"; empty for a bottle in the cellar. */
  drunkDay: string;
  /** "2026-11-20", for the date field; null for a bottle in the cellar. */
  drunkOn: string | null;
  /** 1 to 5, when the bottle was rated. */
  rating: number | null;
  note: string | null;
  /** The name of the event the bottle was opened at, if it belongs to one. */
  event?: string | null;
};

type BottlesProps = {
  wineId: number;
  bottles: BottleView[];
  /** Today as "2026-12-02": the latest day the date field offers. */
  today: string;
  /** How long Undo stays after a bottle is marked as drunk. */
  undoMs?: number;
};

/** The bottle whose day, rating and note are on screen. */
type Open = { id: number; drunkOn: string; rating: number | null; note: string; justDrunk: boolean };

type Reply = {
  bottle?: { id: number; drunkOn?: string; rating?: number | null; note?: string | null };
  error?: string;
  fields?: ConsumedErrors;
} | null;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY_BUTTON = `flex min-h-12 items-center justify-center rounded-card bg-burgundy px-4 text-center text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
const QUIET_BUTTON = `flex min-h-12 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy active:bg-mist/40 disabled:opacity-60 ${FOCUS}`;
const SMALL_BUTTON = `flex min-h-11 items-center text-sm text-sky underline underline-offset-2 disabled:opacity-60 ${FOCUS}`;

const DID_NOT_SAVE = "That did not save. Try again.";
const stars = (rating: number) => "★".repeat(rating) + "☆".repeat(5 - rating);
const RATINGS = [1, 2, 3, 4, 5];

/**
 * A wine's bottles: how many are in the cellar and which have been drunk.
 * One tap marks a bottle as drunk today; the day, a rating and a note can
 * follow or be left. Undo stays for ten seconds, and any drunk bottle can be
 * put back from the list (it then leaves the event it was opened at).
 */
export function Bottles({ wineId, bottles, today, undoMs = 10_000 }: BottlesProps) {
  const router = useRouter();
  const [open, setOpen] = useState<Open | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [errors, setErrors] = useState<ConsumedErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const inCellar = bottles.filter((bottle) => bottle.inCellar);
  const drunk = bottles.filter((bottle) => !bottle.inCellar);

  // Bottles added on the same day share a line.
  const added = new Map<string, number>();
  for (const bottle of inCellar) added.set(bottle.addedDay, (added.get(bottle.addedDay) ?? 0) + 1);

  // Undo goes away by itself; after that the bottle is put back from the list.
  const undoFor = canUndo ? open?.id : undefined;
  useEffect(() => {
    if (undoFor === undefined) return;
    const timer = setTimeout(() => setCanUndo(false), undoMs);
    return () => clearTimeout(timer);
  }, [undoFor, undoMs]);

  async function send(url: string, method: "POST" | "PATCH", body?: unknown): Promise<Reply> {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(url, {
        method,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const reply = (await response.json().catch(() => null)) as Reply;
      if (!response.ok) {
        setErrors(reply?.fields ?? {});
        setNotice(reply?.error ?? DID_NOT_SAVE);
        return null;
      }
      setErrors({});
      // The page reads the bottles again, so the counts and the list follow.
      router.refresh();
      return reply ?? {};
    } catch {
      setNotice(DID_NOT_SAVE);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function drinkOne() {
    const reply = await send(`/api/wines/${wineId}/consume`, "POST");
    if (!reply?.bottle) return;
    setOpen({ id: reply.bottle.id, drunkOn: reply.bottle.drunkOn ?? today, rating: null, note: "", justDrunk: true });
    setCanUndo(true);
  }

  async function putBack(id: number) {
    const reply = await send(`/api/bottles/${id}`, "PATCH", { consumed: false });
    if (!reply) return;
    setOpen(null);
    setCanUndo(false);
    setNotice("Back in the cellar.");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!open) return;
    const reply = await send(`/api/bottles/${open.id}`, "PATCH", {
      drunkOn: open.drunkOn,
      rating: open.rating,
      note: open.note,
    });
    if (!reply) return;
    setOpen(null);
    setCanUndo(false);
    setNotice("Saved.");
  }

  function change(bottle: BottleView) {
    setErrors({});
    setNotice(null);
    setCanUndo(false);
    setOpen({ id: bottle.id, drunkOn: bottle.drunkOn ?? today, rating: bottle.rating, note: bottle.note ?? "", justDrunk: false });
  }

  return (
    <section aria-labelledby="bottles-heading" className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4 text-left">
      <h2 id="bottles-heading" className="text-lg font-semibold text-burgundy">
        Bottles
      </h2>
      <p className="text-base text-ink">
        {inCellar.length === 0 ? "None in the cellar now." : `${countOf(inCellar.length, "bottle")} in the cellar.`}
        {drunk.length > 0 && ` ${countOf(drunk.length, "bottle")} opened.`}
      </p>
      {added.size > 0 && (
        <ul aria-label="In the cellar" className="flex flex-col gap-1 text-sm text-ink/80">
          {[...added].map(([day, count]) => (
            <li key={day}>{day ? `${count} added ${day}` : countOf(count, "bottle")}</li>
          ))}
        </ul>
      )}

      {inCellar.length > 0 && (
        <button type="button" onClick={drinkOne} disabled={busy} className={PRIMARY_BUTTON}>
          Opened a bottle
        </button>
      )}

      <div role="status" className="flex flex-col empty:hidden">
        {open?.justDrunk && (
          <p className="flex flex-wrap items-center justify-between gap-x-3 text-base text-ink">
            <span>Marked as opened today.</span>
            {canUndo && (
              <button type="button" onClick={() => putBack(open.id)} disabled={busy} className={`${SMALL_BUTTON} font-medium`}>
                Undo
              </button>
            )}
          </p>
        )}
        {notice && <p className="text-sm font-medium text-ink">{notice}</p>}
      </div>

      {open && (
        <form onSubmit={save} aria-label="About this bottle" noValidate className="flex flex-col gap-3 rounded-card border border-mist bg-canvas p-3">
          <p className="text-sm text-ink/80">
            {open.justDrunk ? "Add a rating or a note if you like." : "Change the day, the rating or the note."}
          </p>
          <Field label="Day it was opened" error={errors.drunkOn}>
            {(props) => (
              <input
                {...props}
                type="date"
                max={today}
                value={open.drunkOn}
                onChange={(event) => setOpen({ ...open, drunkOn: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>

          <div className="flex flex-col gap-1">
            <p id={`rating-${wineId}`} className="text-sm font-medium text-ink">
              Rating
            </p>
            <div role="group" aria-labelledby={`rating-${wineId}`} className="flex gap-2">
              {RATINGS.map((rating) => {
                const chosen = open.rating === rating;
                return (
                  <button
                    key={rating}
                    type="button"
                    aria-pressed={chosen}
                    aria-label={`${rating} out of 5`}
                    // A second tap on the chosen rating takes it away.
                    onClick={() => setOpen({ ...open, rating: chosen ? null : rating })}
                    className={`flex h-12 flex-1 items-center justify-center rounded-card border text-base font-semibold ${FOCUS} ${
                      chosen ? "border-burgundy bg-burgundy text-canvas" : "border-mist bg-white text-ink"
                    }`}
                  >
                    {rating}
                  </button>
                );
              })}
            </div>
            {errors.rating && <p className="text-sm font-medium text-burgundy">{errors.rating}</p>}
          </div>

          <Field label="Note" error={errors.note}>
            {(props) => (
              <textarea
                {...props}
                rows={3}
                maxLength={MAX_NOTE_LENGTH}
                value={open.note}
                onChange={(event) => setOpen({ ...open, note: event.target.value })}
                className={`${INPUT} py-2`}
              />
            )}
          </Field>

          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={`${PRIMARY_BUTTON} flex-1`}>
              Save
            </button>
            <button type="button" onClick={() => setOpen(null)} disabled={busy} className={`${QUIET_BUTTON} flex-1`}>
              Not now
            </button>
          </div>
          {!open.justDrunk && (
            <button type="button" onClick={() => putBack(open.id)} disabled={busy} className={QUIET_BUTTON}>
              Put it back in the cellar
            </button>
          )}
        </form>
      )}

      {drunk.length > 0 && (
        <ul aria-label="Opened" className="flex flex-col text-sm text-ink/80">
          {drunk.map((bottle) => (
            <li key={bottle.id} className="flex items-center justify-between gap-x-3">
              <span className="flex flex-wrap gap-x-2">
                <span>{bottle.drunkDay ? `Opened ${bottle.drunkDay}` : "Opened"}</span>
                {bottle.rating !== null && (
                  <span className="whitespace-nowrap">
                    <span aria-hidden="true">{stars(bottle.rating)}</span>
                    <span className="sr-only">{bottle.rating} out of 5</span>
                  </span>
                )}
                {bottle.event && <span className="break-words">at {bottle.event}</span>}
              </span>
              <button
                type="button"
                onClick={() => change(bottle)}
                disabled={busy}
                aria-label={`Change the bottle opened ${bottle.drunkDay}`.trim()}
                className={SMALL_BUTTON}
              >
                Change
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
