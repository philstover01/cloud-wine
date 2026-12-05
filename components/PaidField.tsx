"use client";

import { Field, INPUT } from "@/components/WineFields";

type PaidFieldProps = {
  /** Held as text, so a half-typed amount is not lost. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  /** "What you paid", or "What you paid for each" when several bottles are added at once. */
  label?: string;
};

/** What one bottle cost, in US dollars. Optional everywhere it is asked. */
export function PaidField({ value, onChange, error, disabled, label = "What you paid (optional)" }: PaidFieldProps) {
  return (
    <Field label={label} error={error} hint="In US dollars, for one bottle. Leave it empty if you would rather not say.">
      {(props) => (
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base text-ink/70">
            $
          </span>
          <input
            {...props}
            className={`${INPUT} pl-7 tabular-nums`}
            inputMode="decimal"
            autoComplete="off"
            maxLength={12}
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      )}
    </Field>
  );
}
