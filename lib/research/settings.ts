import type { ResearchPauseReason } from "@/lib/db";

type Env = Record<string, string | undefined>;

/** Seconds between one wine's research and the next, unless `RESEARCH_PACE_SECONDS` says otherwise. */
export const DEFAULT_PACE_SECONDS = 2;
const MAX_PACE_SECONDS = 3600;

/**
 * How long the queue waits between wines, in milliseconds. Set
 * `RESEARCH_PACE_SECONDS` (0 or more; fractions allowed) to change it.
 */
export function researchPaceMs(env: Env = process.env): number {
  const text = (env.RESEARCH_PACE_SECONDS ?? "").trim();
  const seconds = text === "" ? DEFAULT_PACE_SECONDS : Number(text);
  if (!Number.isFinite(seconds) || seconds < 0) return DEFAULT_PACE_SECONDS * 1000;
  return Math.round(Math.min(seconds, MAX_PACE_SECONDS) * 1000);
}

/** A wine's research is started at most this many times before it is given up on. */
export const MAX_ATTEMPTS = 3;
/** Wait after a first failure; doubled after each further one. */
export const RETRY_DELAY_MS = 30_000;

/** How long a pause lasts before the queue tries one wine again by itself. */
export const PAUSE_MS: Record<ResearchPauseReason, number> = {
  // Used when the provider did not say how long to wait.
  rate_limit: 60_000,
  usage_limit: 60 * 60_000,
  sign_in: 15 * 60_000,
  setup: 15 * 60_000,
};
/** The longest the queue will take a provider's word for how long to wait. */
export const MAX_PAUSE_MS = 24 * 60 * 60_000;

export type FailureKind =
  | { kind: "pause"; reason: ResearchPauseReason; ms: number }
  /** Worth another try later. */
  | { kind: "retry" }
  /** Trying again would not help. */
  | { kind: "give_up" };

/**
 * What a research failure means for the queue. Told by the error's `name`, so
 * it covers every provider behind the seam (including error classes the
 * Sign in with ChatGPT provider adds) without importing them.
 */
export function classifyFailure(error: unknown): FailureKind {
  const name = error instanceof Error ? error.name : "";
  switch (name) {
    case "AiRateLimitError": {
      const seconds = (error as { retryAfterSeconds?: unknown }).retryAfterSeconds;
      const asked = typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
      return { kind: "pause", reason: "rate_limit", ms: Math.min(asked ?? PAUSE_MS.rate_limit, MAX_PAUSE_MS) };
    }
    case "AiUsageLimitError":
      return { kind: "pause", reason: "usage_limit", ms: PAUSE_MS.usage_limit };
    case "AiSignInRequiredError":
      return { kind: "pause", reason: "sign_in", ms: PAUSE_MS.sign_in };
    case "AiConfigurationError":
      return { kind: "pause", reason: "setup", ms: PAUSE_MS.setup };
    case "AiNotPermittedError":
    case "AiUnsupportedError":
      return { kind: "give_up" };
    default:
      return { kind: "retry" };
  }
}
