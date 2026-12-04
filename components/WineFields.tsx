"use client";

import { type ReactNode, useId } from "react";
import { WINE_COLOURS, type WineColour, type WineDetails } from "@/lib/ai/types";
import type { WineFieldErrors } from "@/lib/wines/details";

/**
 * The wine details form, shared by the confirm screen (one bottle) and rapid
 * add (several). Holds no state of its own.
 */

/** The form holds text; it becomes `WineDetails` when checked and saved. */
export type FormValues = {
  producer: string;
  name: string;
  vintage: string;
  nonVintage: boolean;
  vineyard: string;
  appellation: string;
  subRegion: string;
  region: string;
  country: string;
  grapes: string;
  colour: WineColour | "";
  style: string;
};

export const EMPTY_FORM: FormValues = {
  producer: "",
  name: "",
  vintage: "",
  nonVintage: false,
  vineyard: "",
  appellation: "",
  subRegion: "",
  region: "",
  country: "",
  grapes: "",
  colour: "",
  style: "",
};

const COLOUR_NAMES: Record<WineColour, string> = { red: "Red", white: "White", rose: "Rosé", orange: "Orange" };

export function toForm(details: Partial<WineDetails>): FormValues {
  return {
    producer: details.producer ?? "",
    name: details.name ?? "",
    vintage: typeof details.vintage === "number" ? String(details.vintage) : "",
    nonVintage: details.vintage === null,
    vineyard: details.vineyard ?? "",
    appellation: details.appellation ?? "",
    subRegion: details.subRegion ?? "",
    region: details.region ?? "",
    country: details.country ?? "",
    grapes: (details.grapes ?? []).join(", "),
    colour: details.colour ?? "",
    style: details.style ?? "",
  };
}

/** What `parseWineDetails` checks and the save routes accept. */
export function toPayload(values: FormValues) {
  const year = values.vintage.trim();
  return {
    producer: values.producer,
    name: values.name,
    // Left blank without ticking non-vintage, this stays undefined and is caught as a mistake.
    vintage: values.nonVintage ? null : /^\d{4}$/.test(year) ? Number(year) : year === "" ? undefined : Number.NaN,
    vineyard: values.vineyard,
    appellation: values.appellation,
    subRegion: values.subRegion,
    region: values.region,
    country: values.country,
    grapes: values.grapes.split(/[,;\n]/),
    colour: values.colour === "" ? null : values.colour,
    style: values.style,
  };
}

export const INPUT =
  "min-h-12 w-full rounded-card border border-mist bg-white px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky disabled:bg-canvas disabled:text-ink/50 aria-invalid:border-burgundy";

export function Field({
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

type WineFieldsProps = {
  values: FormValues;
  errors: WineFieldErrors;
  set: <K extends keyof FormValues>(key: K, value: FormValues[K]) => void;
};

/** Producer, wine and the flagged vintage: what tells one wine from another. */
export function WineMainFields({ values, errors, set }: WineFieldsProps) {
  const nonVintageId = useId();
  return (
    <>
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
    </>
  );
}

/** Where it is from and what it is made of. */
export function WineMoreFields({ values, errors, set }: WineFieldsProps) {
  return (
    <>
      <Field label="Vineyard" error={errors.vineyard} hint="Only when the label names one, such as a cru.">
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.vineyard}
            onChange={(e) => set("vineyard", e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>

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

      <Field label="Sub-region" error={errors.subRegion} hint="Between the region and the appellation, such as Central Coast.">
        {(props) => (
          <input
            {...props}
            className={INPUT}
            value={values.subRegion}
            onChange={(e) => set("subRegion", e.target.value)}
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

      <Field label="Color" error={errors.colour}>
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
    </>
  );
}
