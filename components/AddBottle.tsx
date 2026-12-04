"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { downscalePhoto } from "@/lib/photos/downscale";
import { uploadPhoto } from "@/lib/photos/upload";

type Status = "idle" | "saving" | "opening" | "error";

type AddBottleProps = {
  /** Replaced in tests. Shrinks the photo in the browser before upload. */
  prepare?: (file: Blob) => Promise<Blob>;
};

const GENERIC_ERROR = "That photo did not save. Try again.";

/**
 * "Add a bottle": one tap opens the phone's camera. The photo is shrunk in the
 * browser and uploaded, then the confirm screen opens to read the label. The
 * button sits in a slim bar at the bottom of the screen, within reach of a
 * thumb. The other ways to add (several in a row, typing one in) are on the
 * Add screen.
 */
export function AddBottle({ prepare = downscalePhoto }: AddBottleProps) {
  const inputId = useId();
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function upload(file: File) {
    setStatus("saving");
    setError(null);
    try {
      const id = await uploadPhoto(file, prepare);
      setStatus("opening");
      router.push(`/add?photo=${id}`);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : GENERIC_ERROR);
      setStatus("error");
    }
  }

  const saving = status === "saving" || status === "opening";
  const message = status === "saving" ? "Saving the photo…" : status === "opening" ? "Reading the label…" : error;

  return (
    <>
      {/* Canvas behind the button, so a list scrolling underneath stays readable. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-1 border-t border-mist bg-canvas px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {/* Takes no room until there is something to say; stays in place so it is still announced. */}
        <p role="status" className={message ? "text-sm text-ink/80" : "sr-only"}>
          {message}
        </p>
        <input
          id={inputId}
          type="file"
          accept="image/*"
          capture="environment"
          className="peer sr-only"
          disabled={saving}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Clear the field so taking the same shot twice still fires a change.
            event.target.value = "";
            if (file) void upload(file);
          }}
        />
        <label
          htmlFor={inputId}
          className={`flex min-h-12 w-full max-w-md items-center justify-center gap-2 rounded-card bg-burgundy px-6 text-base font-medium text-canvas peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky ${
            saving ? "opacity-60" : "cursor-pointer active:opacity-90"
          }`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 8l4-4 4 4M4 13l4-4 4 4" />
          </svg>
          Add a bottle
        </label>
      </div>
    </>
  );
}
