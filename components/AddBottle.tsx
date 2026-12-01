"use client";

import { useId, useState } from "react";
import { downscalePhoto } from "@/lib/photos/downscale";

type Captured = { id: string; url: string };
type Status = "idle" | "saving" | "error";

type AddBottleProps = {
  /** Replaced in tests. Shrinks the photo in the browser before upload. */
  prepare?: (file: Blob) => Promise<Blob>;
};

const GENERIC_ERROR = "That photo did not save. Try again.";

/**
 * "Add a bottle": one tap opens the phone's camera. The photo is shrunk in the
 * browser, uploaded, and shown back. The button sits at the bottom of the
 * screen, within reach of a thumb.
 */
export function AddBottle({ prepare = downscalePhoto }: AddBottleProps) {
  const inputId = useId();
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<Captured[]>([]);

  async function upload(file: File) {
    setStatus("saving");
    setError(null);
    try {
      const body = new FormData();
      body.append("photo", await prepare(file), "label.jpg");
      const response = await fetch("/api/photos", { method: "POST", body });
      const result = (await response.json().catch(() => null)) as
        | (Captured & { error?: string })
        | null;
      if (!response.ok || !result?.id) {
        throw new Error(result?.error ?? GENERIC_ERROR);
      }
      setCaptured((previous) => [{ id: result.id, url: result.url }, ...previous]);
      setStatus("idle");
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : GENERIC_ERROR);
      setStatus("error");
    }
  }

  const saving = status === "saving";

  return (
    <>
      {captured.length > 0 && (
        <section aria-label="Photos just added" className="w-full">
          <p className="text-sm text-ink/80">
            {captured.length === 1 ? "Photo saved." : `${captured.length} photos saved.`} Reading
            the label comes next.
          </p>
          <ul className="mt-3 grid grid-cols-3 gap-3">
            {captured.map((photo) => (
              <li
                key={photo.id}
                className="aspect-[3/4] overflow-hidden rounded-card border border-mist bg-white"
              >
                {/* Served by our own signed-in-only route, so next/image is not used. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.url} alt="Label photo" className="h-full w-full object-cover" />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 px-6 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <p role="status" className="min-h-5 text-sm text-ink/80">
          {saving ? "Saving the photo…" : error}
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
          className={`flex min-h-14 w-full max-w-md items-center justify-center gap-2 rounded-card bg-burgundy px-6 text-base font-medium text-canvas peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky ${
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
