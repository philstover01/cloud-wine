"use client";

import { useId } from "react";

type PhotoActionsProps = {
  /** Said after each action for screen readers: "bottle 2", "Left rack · row 1 · front". */
  of?: string;
  onRetake: (file: File) => void;
  onReadAgain: () => void;
  onRemove: () => void;
  /** Nothing can be done to the photo just now. */
  disabled?: boolean;
  /** The photo is on its way to the server. It can still be dropped. */
  saving?: boolean;
  /** There is no stored photo to read, or it is being read already. */
  cannotRead?: boolean;
};

const ACTION =
  "flex min-h-11 items-center px-2 text-sm font-medium text-sky underline underline-offset-2 disabled:opacity-60";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";

/**
 * What can be done with a label photo, beside it: take it again, read it
 * again, or drop it. The same three on every screen a label is read on.
 */
export function PhotoActions({ of, onRetake, onReadAgain, onRemove, disabled, saving, cannotRead }: PhotoActionsProps) {
  const inputId = useId();
  const named = (action: string) => (of ? `${action} ${of}` : undefined);
  const busy = disabled || saving;
  return (
    <div className="-ml-2 flex flex-wrap">
      <input
        id={inputId}
        type="file"
        accept="image/*"
        capture="environment"
        className="peer sr-only"
        aria-label={named("Retake")}
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Clear the field so taking the same shot twice still fires a change.
          event.target.value = "";
          if (file) onRetake(file);
        }}
      />
      <label
        htmlFor={inputId}
        className={`${ACTION} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky ${
          busy ? "opacity-60" : "cursor-pointer"
        }`}
      >
        Retake
      </label>
      <button type="button" className={`${ACTION} ${FOCUS}`} disabled={busy || cannotRead} aria-label={named("Read again")} onClick={onReadAgain}>
        Read again
      </button>
      <button type="button" className={`${ACTION} ${FOCUS}`} disabled={disabled} aria-label={named("Remove")} onClick={onRemove}>
        Remove
      </button>
    </div>
  );
}
