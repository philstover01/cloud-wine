/**
 * The models this account may use, from GET /v1/models. No model name is
 * hard-coded anywhere: the list decides.
 */
import { AiConfigurationError, AiError, AiNotPermittedError, AiTimeoutError } from "../types";
import { AiConnectionError } from "../http";
import { API_BASE_URL } from "./constants";
import { errorFromResponse } from "./errors";
import type { FetchLike } from "./oauth";

export type PlanModel = { slug: string; displayName: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isTimeout = (cause: unknown) => cause instanceof Error && cause.name === "TimeoutError";
const notAnswered = (cause: unknown) =>
  isTimeout(cause)
    ? new AiTimeoutError("ChatGPT took too long to answer.")
    : new AiError("Could not reach ChatGPT. Check the network connection.", { code: "unreachable" });

/** Models whose visibility is "list", in the server's order. */
export async function listModels(doFetch: FetchLike, accessToken: string): Promise<PlanModel[]> {
  let response: Response;
  try {
    response = await doFetch(`${API_BASE_URL}/models`, {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    throw notAnswered(cause);
  }
  if (!response.ok) throw await errorFromResponse(response);
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    // A reply that broke off is not an account with no models.
    if (cause instanceof AiConnectionError || isTimeout(cause)) throw notAnswered(cause);
    body = null;
  }
  const listed = isObject(body) && Array.isArray(body.models) ? body.models : [];
  return listed
    .filter(isObject)
    .filter((model) => model.visibility === "list" && typeof model.slug === "string" && model.slug)
    .map((model) => ({
      slug: model.slug as string,
      displayName: typeof model.display_name === "string" && model.display_name ? model.display_name : (model.slug as string),
    }));
}

/**
 * Which model to use: the one named in CHATGPT_MODEL when the account lists
 * it, otherwise the first the server lists. Being listed is not proof of
 * access; a completed request is.
 */
export function chooseModel(models: PlanModel[], preferred: string | null): string {
  if (models.length === 0) {
    throw new AiNotPermittedError("This ChatGPT account does not list any models for plan usage.");
  }
  if (!preferred) return models[0].slug;
  const match = models.find((model) => model.slug === preferred);
  if (!match) {
    throw new AiConfigurationError(
      `CHATGPT_MODEL is "${preferred}", which this ChatGPT account does not list. Available: ${models.map((m) => m.slug).join(", ")}. Remove the setting to use the first one.`,
    );
  }
  return match.slug;
}
