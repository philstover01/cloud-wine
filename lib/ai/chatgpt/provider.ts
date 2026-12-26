/**
 * The Sign in with ChatGPT provider: the three operations of the seam, run
 * on the signed-in person's ChatGPT plan through the public Responses API.
 *
 * No SDK and no retries hidden in one: requests are sent with `aiFetch`.
 * Tokens are never logged; the only thing this file logs is a request id.
 */
import {
  AiConfigurationError,
  AiError,
  AiSignInRequiredError,
  AiTimeoutError,
  AiUnavailableError,
  AiUnsupportedError,
  LABEL_TIMEOUT_MS,
  type AiProvider,
} from "../types";
import { aiFetch } from "../http";
import { parseLabelRead, parseRecommendation, parseResearch, type ResponsesOutput } from "../openai/mapping";
import { maxPicksFor } from "../openai/requests";
import { API_BASE_URL } from "./constants";
import { listAccounts, type CredentialPaths } from "./credentials";
import { PlanUnauthorizedError, errorFromResponse } from "./errors";
import { chooseModel, listModels } from "./models";
import type { FetchLike } from "./oauth";
import {
  assertPlanUsageRequest,
  buildReadLabelRequest,
  buildRecommendRequest,
  buildResearchRequest,
  withoutTextFormat,
  type PlanUsageRequest,
} from "./requests";
import { NOT_SIGNED_IN_MESSAGE, getAccessToken } from "./session";
import { readResponseStream } from "./stream";

/** Research searches the web, so it can take a while. */
export const DEFAULT_TIMEOUT_MS = 180_000;
/** Waits before trying again when plan usage is temporarily unavailable. Bounded: two more tries, then give up. */
export const DEFAULT_RETRY_DELAYS_MS = [1_000, 4_000] as const;
const MODEL_LIST_TTL_MS = 60 * 60 * 1000;

export const SEVERAL_ACCOUNTS_MESSAGE =
  "More than one person is signed in with ChatGPT and this request does not say whose plan to use. One person's plan is never used for another person's request.";

export type ChatGptProviderOptions = CredentialPaths & {
  /** Where CHATGPT_MODEL is read from. Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /**
   * Whose plan to use. Without it the provider works only when exactly one
   * person is signed in; it never picks between people.
   */
  accountId?: string;
  fetch?: FetchLike;
  now?: () => Date;
  timeoutMs?: number;
  retryDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  /** Where the one permitted log line (a request id) goes. Defaults to `console.warn`. */
  log?: (message: string) => void;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createChatGptProvider(options: ChatGptProviderOptions = {}): AiProvider {
  const env = options.env ?? process.env;
  const doFetch: FetchLike = (...args) => (options.fetch ?? aiFetch)(...args);
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? wait;
  const retryDelays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const session = { dataDir: options.dataDir, fetch: doFetch, now };
  const currentYear = () => now().getFullYear();
  const preferredModel = (env.CHATGPT_MODEL ?? "").trim() || null;

  // Model lists are per account: one person's list is never used for another.
  const modelLists = new Map<string, { slug: string; at: number }>();

  async function account(): Promise<string> {
    if (options.accountId) return options.accountId;
    const signedIn = (await listAccounts(session)).filter((a) => a.signedIn);
    if (signedIn.length === 0) throw new AiSignInRequiredError(NOT_SIGNED_IN_MESSAGE);
    if (signedIn.length > 1) throw new AiConfigurationError(SEVERAL_ACCOUNTS_MESSAGE);
    return signedIn[0].id;
  }

  async function model(id: string, accessToken: string): Promise<string> {
    const cached = modelLists.get(id);
    if (cached && now().getTime() - cached.at < MODEL_LIST_TTL_MS) return cached.slug;
    const slug = chooseModel(await listModels(doFetch, accessToken), preferredModel);
    modelLists.set(id, { slug, at: now().getTime() });
    return slug;
  }

  async function post(accessToken: string, body: PlanUsageRequest, timeoutMs: number): Promise<ResponsesOutput> {
    assertPlanUsageRequest(body);
    let response: Response;
    try {
      response = await doFetch(`${API_BASE_URL}/responses`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          accept: "text/event-stream",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? timeoutMs),
      });
    } catch (cause) {
      const timedOut = cause instanceof Error && cause.name === "TimeoutError";
      if (timedOut) throw new AiTimeoutError("ChatGPT took too long to answer.");
      throw new AiError("Could not reach ChatGPT. Check the network connection.", { code: "unreachable" });
    }
    try {
      if (!response.ok) throw await errorFromResponse(response);
      return await readResponseStream(response);
    } catch (error) {
      // Should the API ever echo the token in an error, it goes no further.
      if (error instanceof Error && error.message.includes(accessToken)) {
        error.message = error.message.split(accessToken).join("[removed]");
      }
      throw error;
    }
  }

  /**
   * Send one operation, handling the recoveries the reference allows. `build`
   * gets the account's model. A label read is `quick`: it has less time, and
   * is not waited on and tried again here, because the phone does that once
   * itself (`lib/labels/read.ts`).
   */
  async function run(build: (model: string) => PlanUsageRequest, quick = false): Promise<ResponsesOutput> {
    const waitsAllowed = quick ? 0 : retryDelays.length;
    const id = await account();
    let accessToken = await getAccessToken(id, session);
    let refreshed = false;
    let dropTextFormat = false;
    let waits = 0;

    for (;;) {
      try {
        const body = build(await model(id, accessToken));
        return await post(accessToken, dropTextFormat ? withoutTextFormat(body) : body, quick ? LABEL_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
      } catch (error) {
        if (error instanceof PlanUnauthorizedError) {
          if (error.requestId) (options.log ?? console.warn)(`[cloud-wine] ChatGPT refused a request's sign-in (request ${error.requestId}).`);
          if (!refreshed) {
            // One refresh. Only a terminal refresh error asks the person to sign in again.
            refreshed = true;
            accessToken = await getAccessToken(id, { ...session, rejectedToken: accessToken });
            continue;
          }
          throw new AiError(
            "ChatGPT did not accept the sign-in for this request, even after refreshing it. Try again later; if it keeps happening, sign out and sign in again on the host.",
            { code: error.code, requestId: error.requestId },
          );
        }
        // The JSON-schema format is the one part we can do without: the prompt asks for JSON anyway.
        // The body changes, so the same body is never sent twice. Anything else refused is the operation itself.
        if (error instanceof AiUnsupportedError && !dropTextFormat && error.param?.startsWith("text")) {
          dropTextFormat = true;
          continue;
        }
        if (error instanceof AiUnavailableError && waits < waitsAllowed) {
          await sleep(retryDelays[waits]);
          waits += 1;
          continue;
        }
        throw error;
      }
    }
  }

  return {
    name: "chatgpt",

    async readLabel(image) {
      const output = await run((slug) => buildReadLabelRequest(slug, image), true);
      return parseLabelRead(output.text, currentYear());
    },

    async researchWine(wine) {
      return parseResearch(await run((slug) => buildResearchRequest(slug, wine, currentYear())));
    },

    async recommend(cellar, occasion) {
      const maxPicks = maxPicksFor(occasion);
      // Nothing to choose from: no need to ask.
      if (cellar.length === 0 || maxPicks === 0) return { picks: [] };
      const output = await run((slug) => buildRecommendRequest(slug, cellar, occasion));
      return parseRecommendation(output.text, cellar, maxPicks);
    },
  };
}
