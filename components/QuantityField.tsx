"use client";

import { useId } from "react";
import { Field, INPUT } from "@/components/WineFields";
import type { QuantityRange } from "@/lib/wines/quantity";

type QuantityFieldProps = {
  label: string;
  /** Held as text, like every other field, so a half-typed number is not lost. */
  value: string;
  onChange: (value: string) => void;
  range: QuantityRange;
  error?: string;
  hint?: string;
  disabled?: boolean;
  /** The label beside the stepper on one line, for a bar at the foot of a screen. */
  inline?: boolean;
};

const STEP =
  "flex h-12 w-12 shrink-0 items-center justify-center rounded-card border border-mist bg-white text-xl font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky active:bg-mist/40 disabled:text-ink/30";

/** A number of bottles: type it, or step it with a thumb. */
export function QuantityField({
  label,
  value,
  onChange,
  range,
  error,
  hint,
  disabled,
  inline,
}: QuantityFieldProps) {
  const inlineId = useId();
  const current = /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;
  const step = (by: number) => {
    const from = current ?? (by > 0 ? range.min - 1 : range.min + 1);
    onChange(String(Math.min(range.max, Math.max(range.min, from + by))));
  };

  const stepper = (
    props: {
      id: string;
      "aria-invalid": boolean;
      "aria-describedby": string | undefined;
    },
    narrow = false,
  ) => (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={STEP}
        aria-label="One fewer"
        disabled={disabled || (current !== null && current <= range.min)}
        onClick={() => step(-1)}
      >
        <span aria-hidden="true">−</span>
      </button>
      <input
        {...props}
        className={`${narrow ? INPUT.replace("w-full", "w-16") : INPUT} text-center text-lg font-semibold tabular-nums`}
        inputMode="numeric"
        maxLength={3}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
      />
      <button
        type="button"
        className={STEP}
        aria-label="One more"
        disabled={disabled || (current !== null && current >= range.max)}
        onClick={() => step(1)}
      >
        <span aria-hidden="true">+</span>
      </button>
    </div>
  );

  if (inline) {
    const errorId = `${inlineId}-error`;
    return (
      <div className="flex w-full flex-col gap-1 text-left">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={inlineId} className="text-base font-medium text-ink">
            {label}
          </label>
          {stepper(
            {
              id: inlineId,
              "aria-invalid": Boolean(error),
              "aria-describedby": error ? errorId : undefined,
            },
            true,
          )}
        </div>
        {error && (
          <p id={errorId} className="text-sm font-medium text-burgundy">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <Field label={label} error={error} hint={hint}>
      {(props) => stepper(props)}
    </Field>
  );
}
