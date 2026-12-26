/**
 * Request bodies for the Responses API on ChatGPT plan usage.
 *
 * Plan usage has its own rules (docs/reference/siwc/README.md, "Inference"),
 * so these bodies are built here rather than borrowed from the API-key
 * provider: `stream` is always true, `store` always false, `input` is an
 * array, instructions go in `instructions` (never a system-role item), and
 * none of the rejected fields is ever sent. The prompts and JSON schemas are
 * the shared ones, so both providers ask for the same thing.
 */
import { AiError, AiPhotoError, DRINK_STATUSES, type CellarBottle, type LabelImage, type Occasion, type WineDetails } from "../types";
import {
  LABEL_SCHEMA,
  READ_LABEL_INSTRUCTIONS,
  RECOMMEND_INSTRUCTIONS,
  RECOMMEND_SCHEMA,
  RESEARCH_SCHEMA,
  SUPPORTED_IMAGE_TYPES,
  maxPicksFor,
  researchInstructions,
} from "../openai/requests";

/** Fields plan usage rejects. */
export const REJECTED_FIELDS = [
  "background",
  "conversation",
  "max_output_tokens",
  "max_tool_calls",
  "metadata",
  "moderation",
  "multi_agent",
  "prompt",
  "prompt_cache_retention",
  "safety_identifier",
  "temperature",
  "top_logprobs",
  "top_p",
  "truncation",
  "user",
  "previous_response_id",
] as const;

/** Everything a plan-usage body may contain. Anything else is refused before it is sent. */
const ALLOWED_FIELDS = ["model", "instructions", "input", "text", "tools", "stream", "store"] as const;

type JsonSchema = Record<string, unknown>;
type ContentPart = Record<string, unknown>;

export type PlanUsageRequest = {
  model: string;
  instructions: string;
  input: Array<{ role: "user"; content: ContentPart[] }>;
  text?: { format: { type: "json_schema"; name: string; strict: true; schema: JsonSchema } };
  tools?: Array<{ type: "web_search" }>;
  stream: true;
  store: false;
};

/** Throws unless `body` follows the plan-usage rules. Run on every body just before it is sent. */
export function assertPlanUsageRequest(body: Record<string, unknown>): void {
  const rejected = Object.keys(body).filter((key) => (REJECTED_FIELDS as readonly string[]).includes(key));
  if (rejected.length > 0) throw new AiError(`A plan-usage request may not include: ${rejected.join(", ")}.`);
  const unknown = Object.keys(body).filter((key) => !(ALLOWED_FIELDS as readonly string[]).includes(key));
  if (unknown.length > 0) throw new AiError(`A plan-usage request has unexpected fields: ${unknown.join(", ")}.`);
  if (body.stream !== true) throw new AiError("A plan-usage request must set stream to true.");
  if (body.store !== false) throw new AiError("A plan-usage request must set store to false.");
  if (typeof body.model !== "string" || !body.model) throw new AiError("A plan-usage request needs a model from the account's list.");
  if (!Array.isArray(body.input)) throw new AiError("A plan-usage request must send input as an array.");
  for (const item of body.input) {
    if (typeof item === "object" && item !== null && (item as { role?: unknown }).role === "system") {
      throw new AiError("A plan-usage request may not include a system-role item; use instructions.");
    }
  }
}

const userText = (text: string): ContentPart => ({ type: "input_text", text });

function request(
  model: string,
  instructions: string,
  content: ContentPart[],
  name: string,
  schema: JsonSchema,
  tools?: PlanUsageRequest["tools"],
): PlanUsageRequest {
  const body: PlanUsageRequest = {
    model,
    instructions,
    input: [{ role: "user", content }],
    text: { format: { type: "json_schema", name, strict: true, schema } },
    ...(tools ? { tools } : {}),
    stream: true,
    store: false,
  };
  assertPlanUsageRequest(body);
  return body;
}

/** The same request without the JSON-schema format, for when plan usage refuses it. The prompt still asks for JSON only. */
export function withoutTextFormat(body: PlanUsageRequest): PlanUsageRequest {
  const { text, ...rest } = body;
  void text;
  return rest;
}

export function buildReadLabelRequest(model: string, image: LabelImage): PlanUsageRequest {
  if (image.data.length === 0) throw new AiPhotoError("The label photo is empty.", { code: "empty_image" });
  const mediaType = image.mediaType.trim().toLowerCase();
  if (!(SUPPORTED_IMAGE_TYPES as readonly string[]).includes(mediaType)) {
    throw new AiPhotoError(`Label photos must be JPEG, PNG, WebP or GIF; this one is "${image.mediaType}".`);
  }
  const base64 = Buffer.from(image.data).toString("base64");
  return request(
    model,
    READ_LABEL_INSTRUCTIONS,
    [
      userText("Read this wine label."),
      // Sent inline: the Files upload API is not available on plan usage.
      { type: "input_image", image_url: `data:${mediaType};base64,${base64}`, detail: "high" },
    ],
    "label_read",
    LABEL_SCHEMA,
  );
}

export function buildResearchRequest(model: string, wine: WineDetails, currentYear: number): PlanUsageRequest {
  return request(
    model,
    researchInstructions(currentYear),
    [userText(`Work out the drinking window for this wine:\n${JSON.stringify(wine, null, 2)}`)],
    "wine_research",
    RESEARCH_SCHEMA,
    [{ type: "web_search" }],
  );
}

export function buildRecommendRequest(model: string, cellar: CellarBottle[], occasion: Occasion): PlanUsageRequest {
  const payload = {
    occasion: {
      description: occasion.description,
      guests: occasion.guests ?? null,
      menu: occasion.menu ?? null,
      maxPicks: maxPicksFor(occasion),
    },
    statuses: DRINK_STATUSES,
    bottles: cellar.map((bottle) => ({ bottleId: bottle.bottleId, status: bottle.status, wine: bottle.wine })),
  };
  return request(
    model,
    RECOMMEND_INSTRUCTIONS,
    [userText(`What should we open?\n${JSON.stringify(payload, null, 2)}`)],
    "recommendation",
    RECOMMEND_SCHEMA,
  );
}
