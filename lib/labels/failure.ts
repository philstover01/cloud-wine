import {
  AiConfigurationError,
  AiError,
  AiNotPermittedError,
  AiPhotoError,
  AiRateLimitError,
  AiResponseError,
  AiSignInRequiredError,
  AiTimeoutError,
  AiUnavailableError,
  AiUnsupportedError,
  AiUsageLimitError,
} from "@/lib/ai";
import type { ReadFailReason } from "./reasons";

/** Why a read failed, from the error the provider threw. */
export function readFailReason(error: unknown): ReadFailReason {
  if (error instanceof AiSignInRequiredError) return "sign_in";
  if (error instanceof AiUsageLimitError) return "usage_limit";
  if (error instanceof AiTimeoutError) return "timeout";
  if (error instanceof AiPhotoError) return "photo";
  if (error instanceof AiRateLimitError) return "busy";
  if (error instanceof AiConfigurationError) return "not_set_up";
  if (error instanceof AiNotPermittedError || error instanceof AiUnsupportedError) return "not_allowed";
  if (error instanceof AiUnavailableError) return "unavailable";
  // It answered, but with nothing that could be read as a label.
  if (error instanceof AiResponseError) return "label";
  // Anything else is a fault somewhere on the way, not a verdict on the photo.
  return "unavailable";
}

/** The answer's HTTP status for each reason. */
export const READ_FAIL_STATUS: Record<ReadFailReason, number> = {
  sign_in: 403,
  usage_limit: 429,
  busy: 429,
  timeout: 504,
  unavailable: 502,
  not_set_up: 503,
  not_allowed: 403,
  photo: 422,
  label: 422,
};

// A code or a request id is one short word. Anything else is not logged.
const word = (value: string | null) => (value && /^[\w.:-]{1,80}$/.test(value) && !/^(sk-|eyJ)/.test(value) ? value : "none");

/**
 * The server's log line for a failed read: the reason, the provider's error
 * code and its request id. The error's own message is left out on purpose,
 * because a provider's message can quote what it was sent, a token included.
 */
export function readFailLogLine(reason: ReadFailReason, error?: unknown): string {
  const code = error instanceof AiError ? error.code : null;
  const requestId = error instanceof AiError ? error.requestId : null;
  const kind = error instanceof Error ? error.name : "none";
  return `[cloud-wine] Label read failed: reason ${reason}, code ${word(code)}, request ${word(requestId)}, error ${word(kind)}.`;
}
