"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { WINE_COLOURS, type WineColour, type WineDetails } from "@/lib/ai/types";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";

type ConfirmBottleProps = {
  /** The stored label photo, as returned by the upload: "2026/….jpg". */
  photoId: string;
};

/** The form holds text; it becomes `WineDetails` when checked and saved. */
type FormValues = {
  producer: string;
  name: string;
  vintage: string;
  nonVintage: boolean;
  appellation: string;
  region: string;
  country: string;
  grapes: string;
  colour: WineColour | "";
  style: string;
};

type Phase = "reading" | "editing" | "saving" | "saved";
type Saved = { matched: boolean; bottlesInCellar: number };

const EMPTY: FormValues = {
  producer: "",
  name: "",
  vintage: "",
  nonVintage: false,
  appellation: "",
  region: "",
  country: "",
  grapes: "",
  colour: "",
  style: "",
};

const COLOUR_NAMES: Record<WineColour, string> = { red: "Red", white: "White", rose: "Rosé", orange: "Orange" };

const READ_FAILED = "We could not read this label. Type the details in instead.";
const SAVE_FAILED = "That did not save. Try again.";

function toForm(details: Partial<WineDetails>): FormValues {
  return {
    producer: details.producer ?? "",
    name: details.name ?? "",
    vintage: typeof details.vintage === "number" ? String(details.vintage) : "",
    nonVintage: details.vintage === null,
    appellation: details.appellation ?? "",
    region: details.region ?? "",
    country: details.country ?? "",
    grapes: (details.grapes ?? []).join(", "),
    colour: details.colour ?? "",
    style: details.style ?? "",
  };
}

function toPayload(values: FormValues) {
  const year = values.vintage.trim();
  return {
    producer: values.producer,
    name: values.name,
    // Left blank without ticking non-vintage, this stays undefined and is caught as a mistake.
    vintage: values.nonVintage ? null : /^\d{4}$/.test(year) ? Number(year) : year === "" ? undefined : Number.NaN,
    appellation: values.appellation,
    region: values.region,
    country: values.country,
    grapes: values.grapes.split(/[,;\n]/),
    colour: values.colour === "" ? null : values.colour,
    style: values.style,
  };
}

const INPUT =
  "min-h-12 w-full rounded-card border border-mist bg-white px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky disabled:bg-canvas disabled:text-ink/50 aria-invalid:border-burgundy";

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1 text-left">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": describedBy })}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-ink/70">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-burgundy">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The confirm screen. The label is read, every field is shown for editing with
 * the vintage flagged for a second look, and saving adds the bottle.
 */
export function ConfirmBottle({ photoId }: ConfirmBottleProps) {
  const [phase, setPhase] = useState<Phase>("reading");
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<WineFieldErrors>({});
  const [saved, setSaved] = useState<Saved | null>(null);
  const nonVintageId = useId();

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
      setSaved({ matched: Boolean(result.matched), bottlesInCellar: result.bottlesInCellar });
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

      <Field label="Producer" error={errors.producer}>
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.producer}
            onChange={(e) => set("producer", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

      <Field label="Wine" error={errors.name}>
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

      {/* The vintage is the easiest thing on a label to misread, so it gets its own flagged block. */}
      <div
        data-testid="vintage-check"
        className="flex flex-col gap-2 rounded-card border border-sky bg-mist/40 p-3"
      >
        <p className="flex items-center gap-2 text-left text-sm font-medium text-ink">
          <span className="rounded-full bg-sky px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-white">
            Double-check
          </span>
          Look at the bottle
        </p>
        <Field
          label="Vintage"
          error={errors.vintage}
          hint="The year is the easiest thing to misread on a label."
        >
          {(props) => (
            <input
              {...props}
              className={`${INPUT} text-lg font-semibold`}
              inputMode="numeric"
              maxLength={4}
              placeholder={values.nonVintage ? "Non-vintage" : "Year"}
              value={values.nonVintage ? "" : values.vintage}
              disabled={values.nonVintage}
              onChange={(e) => set("vintage", e.target.value)}
              autoComplete="off"
            />
          )}
        </Field>
        <label htmlFor={nonVintageId} className="flex min-h-11 items-center gap-3 text-left text-base text-ink">
          <input
            id={nonVintageId}
            type="checkbox"
            className="h-6 w-6 accent-sky"
            checked={values.nonVintage}
            onChange={(e) => set("nonVintage", e.target.checked)}
          />
          Non-vintage (no year on the label)
        </label>
      </div>

      <Field label="Appellation" error={errors.appellation}>
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.appellation}
            onChange={(e) => set("appellation", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

      <Field label="Region" error={errors.region}>
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.region}
            onChange={(e) => set("region", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

      <Field label="Country" error={errors.country}>
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.country}
            onChange={(e) => set("country", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

      <Field label="Grapes" error={errors.grapes} hint="Separate several with commas.">
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.grapes}
            onChange={(e) => set("grapes", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

      <Field label="Colour" error={errors.colour}>
        {(props) => (
          <select
            {...props}
            className={INPUT}
            value={values.colour}
            onChange={(e) => set("colour", e.target.value as WineColour | "")}
          >
            <option value="">Not sure</option>
            {WINE_COLOURS.map((colour) => (
              <option key={colour} value={colour}>
                {COLOUR_NAMES[colour]}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field label="Style" error={errors.style} hint="Still, sparkling, fortified, sweet…">
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.style}
            onChange={(e) => set("style", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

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
