"use client";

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
};

const STEP =
  "flex h-12 w-12 shrink-0 items-center justify-center rounded-card border border-mist bg-white text-xl font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky active:bg-mist/40 disabled:text-ink/30";

/** A number of bottles: type it, or step it with a thumb. */
export function QuantityField({ label, value, onChange, range, error, hint, disabled }: QuantityFieldProps) {
  const current = /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;
  const step = (by: number) => {
    const from = current ?? (by > 0 ? range.min - 1 : range.min + 1);
    onChange(String(Math.min(range.max, Math.max(range.min, from + by))));
  };

  return (
    <Field label={label} error={error} hint={hint}>
      {(props) => (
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
            className={`${INPUT} text-center text-lg font-semibold`}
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
      )}
    </Field>
  );
}
