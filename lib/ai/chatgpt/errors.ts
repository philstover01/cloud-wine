/**
 * Plan-usage errors, mapped to the seam's error types as
 * docs/reference/siwc/README.md ("Errors") says to handle each one.
 */
import {
  AiError,
  AiNotPermittedError,
  AiPhotoError,
  AiRateLimitError,
  AiUnavailableError,
  AiUnsupportedError,
  AiUsageLimitError,
  isPhotoErrorCode,
  type AiErrorDetail,
} from "../types";

/**
 * The API refused the access token (401). Internal to this provider: it
 * tries one refresh, and only a terminal refresh error asks for sign-in again.
 */
export class PlanUnauthorizedError extends AiError {
  constructor(detail: AiErrorDetail = {}) {
    super("ChatGPT did not accept the sign-in for this request.", detail);
    this.name = "PlanUnauthorizedError";
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const short = (value: unknown, length = 200) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, length) : "";

export type StructuredError = { code: string | null; message: string; param: string | null };

/** The `error` object of a failed reply or a `response.failed` event, if there is one. */
export function structuredError(body: unknown): StructuredError | null {
  if (!isObject(body) || !isObject(body.error)) return null;
  const { code, message, param } = body.error;
  return { code: short(code, 80) || null, message: short(message), param: short(param, 120) || null };
}

const requestIdNote = (requestId?: string | null) => (requestId ? ` (request ${requestId})` : "");

/** Errors with a stable code. Null when the code is not one we know. */
function fromCode(error: StructuredError, detail: AiErrorDetail): AiError | null {
  switch (error.code) {
    case "subscription_sharing_user_not_eligible":
      return new AiNotPermittedError(
        "This ChatGPT account cannot be used for plan usage in apps. Signing in again will not change that; an API key (AI_PROVIDER=openai) is the other way.",
        detail,
      );
    case "subscription_sharing_usage_limit_exceeded":
      return new AiUsageLimitError(
        "The ChatGPT plan's usage limit has been reached, so AI requests are paused. ChatGPT settings → Usage shows where it stands.",
        detail,
      );
    case "subscription_sharing_usage_unavailable":
    case "subscription_sharing_user_unavailable":
      return new AiUnavailableError("ChatGPT plan usage is unavailable just now. Try again in a little while.", detail);
    case "subscription_sharing_unsupported_capability":
      return new AiUnsupportedError(
        `ChatGPT plan usage does not support part of this request${error.param ? ` (${error.param})` : ""}.`,
        error.param,
        detail,
      );
    case "subscription_sharing_route_not_supported":
      return new AiError(`Plan usage does not support this API route${requestIdNote(detail.requestId)}. This is a fault in Cloud Wine.`, detail);
    case "subscription_sharing_invalid_user":
      return new PlanUnauthorizedError(detail);
    case "chatpass_v2_scope_not_authorized":
    case "chatpass_v2_invalid_authorization_context":
      return new AiNotPermittedError(
        "This sign-in is not authorized for plan usage. Sign out and sign in again on the host, allowing plan usage.",
        detail,
      );
    default:
      return isPhotoErrorCode(error.code) ? new AiPhotoError("ChatGPT could not open the photo.", detail) : null;
  }
}

function retryAfterSeconds(headers: Headers): number | null {
  const seconds = Number(headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/** The error for a reply that failed before any stream opened. */
export async function errorFromResponse(response: Response): Promise<AiError> {
  const requestId = short(response.headers.get("x-request-id"), 80) || null;
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // No JSON body: the status will have to do.
  }
  const error = structuredError(body);
  const detail = { code: error?.code ?? `http_${response.status}`, requestId };
  const known = error ? fromCode(error, detail) : null;
  if (known) return known;

  // No stable code. A `{"detail": …}` body is diagnostic text only, so it is not shown.
  const { status } = response;
  const note = requestIdNote(requestId);
  if (status === 401) return new PlanUnauthorizedError(detail);
  if (status === 403) return new AiNotPermittedError(`ChatGPT refused this request (HTTP 403)${note}.`, detail);
  if (status === 429) {
    return new AiRateLimitError(`ChatGPT asked us to slow down${note}.`, retryAfterSeconds(response.headers), detail);
  }
  if (status >= 500) return new AiUnavailableError(`ChatGPT is unavailable just now (HTTP ${status})${note}.`, detail);
  return new AiError(`ChatGPT returned an error (HTTP ${status})${error?.message ? `: ${error.message}` : ""}${note}.`, detail);
}

/** The error for a `response.failed` event, which can carry the same codes mid-stream. */
export function errorFromFailedEvent(response: unknown): AiError {
  const error = structuredError(response);
  const requestId = isObject(response) ? short(response.id, 80) || null : null;
  const detail = { code: error?.code ?? null, requestId };
  const known = error ? fromCode(error, detail) : null;
  return known ?? new AiError(`ChatGPT could not answer${error?.message ? `: ${error.message}` : "."}`, detail);
}
