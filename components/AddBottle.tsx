"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { downscalePhoto } from "@/lib/photos/downscale";

/** What the upload route answers with. */
type Captured = { id: string; url: string };
type Status = "idle" | "saving" | "opening" | "error";

type AddBottleProps = {
  /** Replaced in tests. Shrinks the photo in the browser before upload. */
  prepare?: (file: Blob) => Promise<Blob>;
};

const GENERIC_ERROR = "That photo did not save. Try again.";

/**
 * "Add a bottle": one tap opens the phone's camera. The photo is shrunk in the
 * browser and uploaded, then the confirm screen opens to read the label. The
 * button sits at the bottom of the screen, within reach of a thumb.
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
      const body = new FormData();
      body.append("photo", await prepare(file), "label.jpg");
      const response = await fetch("/api/photos", { method: "POST", body });
      const result = (await response.json().catch(() => null)) as
        | (Captured & { error?: string })
        | null;
      if (!response.ok || !result?.id) {
        throw new Error(result?.error ?? GENERIC_ERROR);
      }
      setStatus("opening");
      router.push(`/add?photo=${result.id}`);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : GENERIC_ERROR);
      setStatus("error");
    }
  }

  const saving = status === "saving" || status === "opening";

  return (
    <>
      {/* Canvas behind the button, so a list scrolling underneath stays readable. */}
      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <p role="status" className="min-h-5 text-sm text-ink/80">
          {status === "saving" ? "Saving the photo…" : status === "opening" ? "Reading the label…" : error}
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
        <div className="flex flex-wrap items-center justify-center gap-x-2">
          <Link
            href="/add/several"
            className="flex min-h-11 items-center px-3 text-sm text-sky underline underline-offset-2"
          >
            Add several in a row
          </Link>
          <Link
            href="/add/by-hand"
            className="flex min-h-11 items-center px-3 text-sm text-sky underline underline-offset-2"
          >
            Type one in
          </Link>
        </div>
      </div>
    </>
  );
}
