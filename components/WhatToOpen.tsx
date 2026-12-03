"use client";

import Link from "next/link";
import { type FormEvent, useId, useState } from "react";
import { LabelPhoto } from "@/components/Cellar";
import { StatusChip } from "@/components/StatusChip";
import { countOf } from "@/lib/cellar/list";
import { GUESTS_RANGE, OCCASION_TEXT_MAX, type OccasionFieldErrors, parseOccasion } from "@/lib/sommelier/occasion";
import type { Suggestion } from "@/lib/sommelier/suggest";

const FAILED = "We could not come up with suggestions. Try again.";
const LOOK_AGAIN = "Some details need another look.";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY = `flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
const QUIET = `mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2 ${FOCUS}`;
const INPUT = `w-full rounded-card border border-mist bg-white px-3 py-2.5 text-base text-ink placeholder:text-ink/60 ${FOCUS}`;

type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => React.ReactNode;
};

function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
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

function Pick({ pick }: { pick: Suggestion }) {
  const { wine } = pick;
  return (
    <li>
      <Link
        href={`/wines/${wine.id}`}
        className={`flex gap-3 rounded-card border border-mist bg-white p-3 text-left active:bg-mist/30 ${FOCUS}`}
      >
        <LabelPhoto wine={wine} className="h-20 w-14" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-base font-semibold text-ink">{wine.producer}</span>
            <span className="shrink-0 text-sm text-ink/80">{countOf(wine.bottles, "bottle")}</span>
          </span>
          <span className="text-base text-ink">
            {wine.name} {wine.vintage ?? "NV"}
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusChip status={wine.status} />
          </span>
          <span className="mt-2 text-sm text-ink">{pick.reason}</span>
        </span>
      </Link>
    </li>
  );
}

/**
 * "What should we open?": the occasion, how many people and the menu in free
 * text, then a few bottles from the cellar with a short reason each.
 */
export function WhatToOpen() {
  const [description, setDescription] = useState("");
  const [guests, setGuests] = useState("");
  const [menu, setMenu] = useState("");
  const [errors, setErrors] = useState<OccasionFieldErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [picks, setPicks] = useState<Suggestion[] | null>(null);

  async function ask(event: FormEvent) {
    event.preventDefault();
    const parsed = parseOccasion({ description, guests, menu });
    setErrors(parsed.ok ? {} : parsed.errors);
    if (!parsed.ok) {
      setNotice(LOOK_AGAIN);
      return;
    }
    setNotice(null);
    setAsking(true);
    try {
      const response = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.occasion),
      });
      const result = (await response.json().catch(() => null)) as
        | { picks?: Suggestion[]; error?: string; fields?: OccasionFieldErrors }
        | null;
      if (!response.ok || !Array.isArray(result?.picks)) {
        setErrors(result?.fields ?? {});
        throw new Error(result?.error ?? FAILED);
      }
      setPicks(result.picks);
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : FAILED);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={ask} noValidate className="flex flex-col gap-4">
        <Field label="What is the occasion?" error={errors.description}>
          {({ id, describedBy, invalid }) => (
            <textarea
              id={id}
              rows={2}
              maxLength={OCCASION_TEXT_MAX}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Friday dinner with the neighbours"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              className={INPUT}
            />
          )}
        </Field>
        <Field label="How many people?" error={errors.guests}>
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={guests}
              onChange={(event) => setGuests(event.target.value)}
              placeholder={`${GUESTS_RANGE.min} to ${GUESTS_RANGE.max}, if you like`}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              className={`min-h-12 tabular-nums ${INPUT}`}
            />
          )}
        </Field>
        <Field
          label="What are you eating?"
          hint="Wines that are still too young are left out unless you ask for one."
          error={errors.menu}
        >
          {({ id, describedBy, invalid }) => (
            <textarea
              id={id}
              rows={2}
              maxLength={OCCASION_TEXT_MAX}
              value={menu}
              onChange={(event) => setMenu(event.target.value)}
              placeholder="Roast lamb, then cheese"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              className={INPUT}
            />
          )}
        </Field>

        <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
          {asking ? "Looking through the cellar…" : notice}
        </p>
        <button type="submit" disabled={asking} className={PRIMARY}>
          {picks === null ? "Suggest bottles" : "Suggest again"}
        </button>
      </form>

      {picks !== null && !asking && (
        <section aria-labelledby="suggestions" aria-live="polite" className="flex flex-col gap-3">
          <h2 id="suggestions" className="text-lg font-semibold text-burgundy">
            {picks.length === 0 ? "Nothing stands out" : picks.length === 1 ? "Open this" : "Open one of these"}
          </h2>
          {picks.length === 0 ? (
            <p className="text-base text-ink/80">
              Nothing in the cellar suits this just now. Try saying it another way, or ask for a young wine.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {picks.map((pick) => (
                <Pick key={pick.bottleId} pick={pick} />
              ))}
            </ul>
          )}
        </section>
      )}

      <Link href="/" className={QUIET}>
        Back to the cellar
      </Link>
    </div>
  );
}
