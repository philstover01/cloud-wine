"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import type { WineDetails } from "@/lib/ai/types";
import {
  EMPTY_FORM,
  type FormValues,
  WineMainFields,
  WineMoreFields,
  toForm,
  toPayload,
} from "@/components/WineFields";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";

type ConfirmBottleProps = {
  /** The stored label photo, as returned by the upload: "2026/….jpg". */
  photoId: string;
};

type Phase = "reading" | "editing" | "saving" | "saved";
type Saved = { wineId: number | null; matched: boolean; bottlesInCellar: number };

const READ_FAILED = "We could not read this label. Type the details in instead.";
const SAVE_FAILED = "That did not save. Try again.";

/**
 * The confirm screen. The label is read, every field is shown for editing with
 * the vintage flagged for a second look, and saving adds the bottle.
 */
export function ConfirmBottle({ photoId }: ConfirmBottleProps) {
  const [phase, setPhase] = useState<Phase>("reading");
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<WineFieldErrors>({});
  const [saved, setSaved] = useState<Saved | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/labels/read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ photoId }),
          signal: controller.signal,
        });
        const result = (await response.json().catch(() => null)) as {
          details?: WineDetails;
          error?: string;
        } | null;
        if (controller.signal.aborted) return;
        if (response.ok && result?.details) setValues(toForm(result.details));
        else setNotice(result?.error ?? READ_FAILED);
      } catch {
        if (controller.signal.aborted) return;
        setNotice(READ_FAILED);
      }
      setPhase("editing");
    })();
    return () => controller.abort();
  }, [photoId]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const parsed = parseWineDetails(toPayload(values));
    if (!parsed.ok) {
      setErrors(parsed.errors);
      setNotice("Some details need another look.");
      return;
    }
    setErrors({});
    setNotice(null);
    setPhase("saving");
    try {
      const response = await fetch("/api/bottles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId, wine: parsed.wine }),
      });
      const result = (await response.json().catch(() => null)) as
        | (Partial<Saved> & { error?: string; fields?: WineFieldErrors })
        | null;
      if (!response.ok || typeof result?.bottlesInCellar !== "number") {
        setErrors(result?.fields ?? {});
        throw new Error(result?.error ?? SAVE_FAILED);
      }
      setSaved({
        wineId: typeof result.wineId === "number" ? result.wineId : null,
        matched: Boolean(result.matched),
        bottlesInCellar: result.bottlesInCellar,
      });
      setPhase("saved");
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
      setPhase("editing");
    }
  }

  const photo = (
    <div className="mx-auto aspect-[3/4] w-40 overflow-hidden rounded-card border border-mist bg-white">
      {/* Served by our own signed-in-only route, so next/image is not used. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/photos/${photoId}`} alt="Label photo" className="h-full w-full object-cover" />
    </div>
  );

  if (phase === "saved" && saved) {
    const wine = [values.producer.trim(), values.name.trim(), values.nonVintage ? "NV" : values.vintage.trim()]
      .filter(Boolean)
      .join(" ");
    return (
      <section className="flex flex-col gap-5 pb-10 text-center" aria-live="polite">
        <h1 className="text-2xl font-semibold text-burgundy">Added to the cellar</h1>
        {photo}
        <p className="text-base text-ink">{wine}</p>
        <p className="text-base text-ink/80">
          {saved.matched
            ? saved.bottlesInCellar === 1
              ? "You have had this wine before. This is the only bottle in the cellar now."
              : `You already had this wine. That makes ${saved.bottlesInCellar} bottles in the cellar.`
            : "A new wine for the list."}
        </p>
        <Link
          href="/"
          className="flex min-h-14 items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas active:opacity-90"
        >
          Add another bottle
        </Link>
        {saved.wineId !== null && (
          <Link
            href={`/wines/${saved.wineId}/edit`}
            className="mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2"
          >
            Change this wine
          </Link>
        )}
      </section>
    );
  }

  if (phase === "reading") {
    return (
      <section className="flex flex-col gap-5 text-center">
        <h1 className="text-2xl font-semibold text-burgundy">Check the label</h1>
        {photo}
        <p role="status" className="text-base text-ink/80">
          Reading the label…
        </p>
      </section>
    );
  }

  const saving = phase === "saving";

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <h1 className="text-center text-2xl font-semibold text-burgundy">Check the label</h1>
      {photo}
      <p className="text-center text-sm text-ink/80">
        Change anything that does not match the bottle, then add it.
      </p>

      <WineMainFields values={values} errors={errors} set={set} />
      <WineMoreFields values={values} errors={errors} set={set} />

      <Link
        href="/"
        className="mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2"
      >
        Not now
      </Link>

      {/* Stays within reach of a thumb however long the form is. */}
      <div className="sticky bottom-0 -mx-6 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
          {saving ? "Adding the bottle…" : notice}
        </p>
        <button
          type="submit"
          disabled={saving}
          className="flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60"
        >
          Add to the cellar
        </button>
      </div>
    </form>
  );
}
