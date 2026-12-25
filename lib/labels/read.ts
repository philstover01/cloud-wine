// The browser's half of reading a label. No Node imports here.
import type { WineDetails } from "@/lib/ai/types";
import { type ReadFailure, isReadFailReason } from "./reasons";

export type LabelRead = { ok: true; details: WineDetails } | { ok: false; failure: ReadFailure };

/** How long to wait before the one automatic retry. */
export const READ_RETRY_MS = 1_000;

async function ask(photoId: string, signal?: AbortSignal): Promise<LabelRead & { retry?: boolean }> {
  let response: Response;
  let result: { details?: WineDetails; reason?: unknown; again?: unknown } | null;
  try {
    response = await fetch("/api/labels/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ photoId }),
      signal,
    });
    result = (await response.json().catch(() => null)) as typeof result;
  } catch {
    return { ok: false, failure: { reason: "offline" } };
  }
  if (response.ok && result?.details) return { ok: true, details: result.details };
  if (isReadFailReason(result?.reason)) {
    const { reason } = result;
    return {
      ok: false,
      failure: { reason, ...(result.again === true ? { again: true } : {}) },
      retry: reason === "timeout" || reason === "unavailable",
    };
  }
  // No reason given: a fault in the app itself, or something in front of it.
  return { ok: false, failure: { reason: "unavailable" }, retry: response.status >= 500 };
}

/**
 * Reads a stored label photo. A timeout or a 5xx is tried once more by itself
 * before the read is called failed. The retry is here and not on the server
 * so that each request stays short enough for a phone's browser to wait for.
 */
export async function readLabel(
  photoId: string,
  { signal, retryMs = READ_RETRY_MS }: { signal?: AbortSignal; retryMs?: number } = {},
): Promise<LabelRead> {
  let read = await ask(photoId, signal);
  if (!read.ok && read.retry && !signal?.aborted) {
    await new Promise((resolve) => setTimeout(resolve, retryMs));
    if (!signal?.aborted) read = await ask(photoId, signal);
  }
  return read.ok ? { ok: true, details: read.details } : { ok: false, failure: read.failure };
}
