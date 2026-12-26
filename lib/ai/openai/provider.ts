/**
 * The OpenAI Responses API behind the seam.
 *
 * `createResponsesProvider` is the shared part: it sends the request bodies
 * from `requests.ts` and maps the replies with `mapping.ts`, and is told how
 * to authorise by its caller. `createOpenAiProvider` authorises with the API
 * key in `OPENAI_API_KEY`.
 *
 * No SDK: the API is called with `aiFetch`.
 */
import {
  AiConfigurationError,
  AiError,
  AiPhotoError,
  AiRateLimitError,
  AiResponseError,
  AiTimeoutError,
  AiUnavailableError,
  LABEL_TIMEOUT_MS,
  isPhotoErrorCode,
  type AiProvider,
} from "../types";
import { AiConnectionError, aiFetch, type AiFetch } from "../http";
import { parseLabelRead, parseRecommendation, parseResearch, readResponsesOutput, type ResponsesOutput } from "./mapping";
import {
  DEFAULT_OPENAI_MODEL,
  buildReadLabelRequest,
  buildRecommendRequest,
  buildResearchRequest,
  maxPicksFor,
  type ResponsesRequest,
} from "./requests";

export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
/** Research searches the web, so it can take a while. */
export const DEFAULT_TIMEOUT_MS = 180_000;

export type ResponsesProviderOptions = {
  name: string;
  /** For example "https://api.openai.com/v1". */
  baseUrl: string;
  model: string;
  /**
   * Headers that authorise one request. Called before every request, so a
   * token can be refreshed; throw `AiConfigurationError` when not set up.
   */
  authorise: () => Promise<Record<string, string>> | Record<string, string>;
  fetch?: AiFetch;
  /** The clock, for "the current year". */
  now?: () => Date;
  timeoutMs?: number;
};

const unreachable = () => new AiError("Could not reach OpenAI. Check the network connection.", { code: "unreachable" });
const timedOut = (cause: unknown) => cause instanceof Error && cause.name === "TimeoutError";

function retryAfterSeconds(response: Response): number | null {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/** The API's own error message and code, when the body carries them. */
async function apiError(response: Response): Promise<{ message: string; code: string | null }> {
  let message = "";
  let code: string | null = null;
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "error" in body) {
      const error = (body as { error: unknown }).error;
      if (typeof error === "object" && error !== null) {
        const said = error as { message?: unknown; code?: unknown };
        if (typeof said.message === "string") message = said.message.replace(/\s+/g, " ").trim().slice(0, 300);
        if (typeof said.code === "string") code = said.code.trim().slice(0, 80) || null;
      }
    }
  } catch {
    // Not JSON; the status code will have to do.
  }
  return { message, code };
}

export function createResponsesProvider(options: ResponsesProviderOptions): AiProvider {
  const { name, model } = options;
  const url = `${options.baseUrl.replace(/\/+$/, "")}/responses`;
  const now = options.now ?? (() => new Date());
  const currentYear = () => now().getFullYear();

  async function send(body: ResponsesRequest, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ResponsesOutput> {
    const auth = await options.authorise();
    const doFetch = options.fetch ?? aiFetch;

    let response: Response;
    try {
      response = await doFetch(url, {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? timeoutMs),
      });
    } catch (cause) {
      if (timedOut(cause)) throw new AiTimeoutError("OpenAI took too long to answer.");
      throw unreachable();
    }

    if (!response.ok) {
      const { message, code } = await apiError(response);
      const said = message ? `: ${message}` : ".";
      const detail = { code: code ?? `http_${response.status}`, requestId: response.headers.get("x-request-id")?.slice(0, 80) || null };
      if (response.status === 401 || response.status === 403) {
        throw new AiConfigurationError(`OpenAI did not accept the credentials (HTTP ${response.status})${said}`, detail);
      }
      if (response.status === 429) {
        throw new AiRateLimitError(`OpenAI asked us to slow down${said}`, retryAfterSeconds(response), detail);
      }
      if (isPhotoErrorCode(code)) throw new AiPhotoError("OpenAI could not open the photo.", detail);
      const words = `OpenAI returned an error (HTTP ${response.status})${said}`;
      throw response.status >= 500 ? new AiUnavailableError(words, detail) : new AiError(words, detail);
    }

    let reply: unknown;
    try {
      reply = await response.json();
    } catch (cause) {
      if (timedOut(cause)) throw new AiTimeoutError("OpenAI took too long to answer.");
      if (cause instanceof AiConnectionError) throw unreachable();
      throw new AiResponseError("OpenAI sent a reply that is not JSON.");
    }
    return readResponsesOutput(reply);
  }

  return {
    name,

    async readLabel(image) {
      const output = await send(buildReadLabelRequest(model, image), LABEL_TIMEOUT_MS);
      return parseLabelRead(output.text, currentYear());
    },

    async researchWine(wine) {
      return parseResearch(await send(buildResearchRequest(model, wine, currentYear())));
    },

    async recommend(cellar, occasion) {
      const maxPicks = maxPicksFor(occasion);
      // Nothing to choose from: no need to ask.
      if (cellar.length === 0 || maxPicks === 0) return { picks: [] };
      const output = await send(buildRecommendRequest(model, cellar, occasion));
      return parseRecommendation(output.text, cellar, maxPicks);
    },
  };
}

export type OpenAiProviderOptions = {
  /** Where OPENAI_API_KEY, OPENAI_MODEL and OPENAI_BASE_URL are read from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  fetch?: AiFetch;
  now?: () => Date;
  timeoutMs?: number;
};

export const MISSING_KEY_MESSAGE =
  "AI_PROVIDER is \"openai\" but OPENAI_API_KEY is not set. Add your OpenAI API key to .env.local, or set AI_PROVIDER=stub to run without one.";

/**
 * The API-key provider. A missing key does not stop the app from starting:
 * each operation rejects with an `AiConfigurationError` that says what to set.
 */
export function createOpenAiProvider(options: OpenAiProviderOptions = {}): AiProvider {
  const env = options.env ?? process.env;
  const apiKey = (env.OPENAI_API_KEY ?? "").trim();

  return createResponsesProvider({
    name: "openai",
    baseUrl: (env.OPENAI_BASE_URL ?? "").trim() || DEFAULT_OPENAI_BASE_URL,
    model: (env.OPENAI_MODEL ?? "").trim() || DEFAULT_OPENAI_MODEL,
    authorise: () => {
      if (!apiKey) throw new AiConfigurationError(MISSING_KEY_MESSAGE);
      return { authorization: `Bearer ${apiKey}` };
    },
    fetch: options.fetch,
    now: options.now,
    timeoutMs: options.timeoutMs,
  });
}
