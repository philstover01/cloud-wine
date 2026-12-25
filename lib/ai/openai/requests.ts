/**
 * Request bodies for the OpenAI Responses API: the prompts and the strict JSON
 * schemas for the three operations of the seam.
 *
 * Nothing here knows how the request is authorised or sent, so the same
 * bodies serve any provider that speaks the Responses API.
 */
import {
  AiPhotoError,
  CONFIDENCE_LEVELS,
  DRINK_STATUSES,
  MAX_GRAPE_SOURCES,
  ORIGIN_BASES,
  RUNGS,
  SOURCE_SUBJECTS,
  WINE_COLOURS,
  type CellarBottle,
  type LabelImage,
  type Occasion,
  type WineDetails,
} from "../types";
import { MAX_PROFILE_LINE } from "../profile";

export const DEFAULT_OPENAI_MODEL = "gpt-5";
export const DEFAULT_MAX_PICKS = 3;

/** Photo types the Responses API accepts as image input. */
export const SUPPORTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

type JsonSchema = Record<string, unknown>;

export type ResponsesRequest = {
  model: string;
  instructions: string;
  input: Array<{ role: "user"; content: Array<Record<string, unknown>> }>;
  text: { format: { type: "json_schema"; name: string; strict: true; schema: JsonSchema } };
  tools?: Array<{ type: string }>;
  /** Cellar details are not kept on OpenAI's side. */
  store: false;
};

const nullable = (type: string) => ({ type: [type, "null"] });

function object(properties: Record<string, JsonSchema>): JsonSchema {
  // Strict mode: every property is required and nothing else is allowed.
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

export const LABEL_SCHEMA = object({
  producer: { type: "string" },
  name: { type: "string" },
  vintage: nullable("integer"),
  appellation: nullable("string"),
  region: nullable("string"),
  subRegion: nullable("string"),
  country: nullable("string"),
  vineyard: nullable("string"),
  grapes: { type: "array", items: { type: "string" } },
  colour: { type: ["string", "null"], enum: [...WINE_COLOURS, null] },
  style: nullable("string"),
});

/** What the model calls a page it opened only to find coordinates. Such a page is never a source. */
export const LOCATION_ONLY = "location";
/** What the model calls a point that is only the middle of a large area. Such a point is never kept. */
export const AREA_CENTRE = "area_centre";

export const RESEARCH_SCHEMA = object({
  readyFrom: nullable("integer"),
  peak: nullable("integer"),
  drinkBy: nullable("integer"),
  rung: { type: "integer", enum: [...RUNGS] },
  confidence: { type: "string", enum: [...CONFIDENCE_LEVELS] },
  reason: { type: "string" },
  sources: {
    type: "array",
    items: object({
      title: { type: "string" },
      url: { type: "string" },
      about: { type: "string", enum: [...SOURCE_SUBJECTS, LOCATION_ONLY] },
    }),
  },
  details: object({
    appellation: nullable("string"),
    region: nullable("string"),
    subRegion: nullable("string"),
    country: nullable("string"),
    vineyard: nullable("string"),
    grapes: { type: "array", items: { type: "string" } },
  }),
  grapeSources: {
    type: "array",
    items: object({
      area: { type: "string" },
      source: { anyOf: [object({ title: { type: "string" }, url: { type: "string" } }), { type: "null" }] },
    }),
  },
  profile: {
    anyOf: [
      object({
        style: nullable("string"),
        taste: nullable("string"),
        producer: nullable("string"),
        foods: { type: "array", items: { type: "string" } },
      }),
      { type: "null" },
    ],
  },
  price: {
    anyOf: [
      object({
        low: { type: "number" },
        high: { type: "number" },
        confidence: { type: "string", enum: [...CONFIDENCE_LEVELS] },
        asOf: nullable("string"),
        sources: { type: "array", items: object({ title: { type: "string" }, url: { type: "string" } }) },
      }),
      { type: "null" },
    ],
  },
  origin: {
    anyOf: [
      object({
        lat: { type: "number" },
        lng: { type: "number" },
        basis: { type: "string", enum: [...ORIGIN_BASES, AREA_CENTRE] },
      }),
      { type: "null" },
    ],
  },
});

export const RECOMMEND_SCHEMA = object({
  picks: { type: "array", items: object({ bottleId: { type: "integer" }, reason: { type: "string" } }) },
});

export const READ_LABEL_INSTRUCTIONS = `You read wine labels for a household cellar app. Look at the photo and report only what the label shows.

- producer: the winery or domaine. name: the cuvée or wine name without the producer or the vintage; if the label gives none, use the appellation or the grape.
- vintage: the four-digit year printed on the label. Read it digit by digit. Use null for a non-vintage wine or when no year is legible; never guess a year.
- appellation, region, country: as printed, or what the printed appellation plainly implies. Use null when you cannot tell. Never give a narrower appellation than the label prints: a wine labeled "California" stays "California".
- subRegion: the area between the region and the appellation ("Central Coast", "Montalcino") when the label prints it or the printed appellation plainly implies it; otherwise null.
- vineyard: a vineyard or cru named on the label ("Bien Nacido Vineyard", "Vigna Piaggia", "Les Amoureuses"), or null.
- grapes: only varieties printed on the label, or ones the appellation requires. An empty list when unknown.
- colour: red, white, rose or orange, or null when you cannot tell.
- style: one or two plain words such as still, sparkling, fortified or sweet, or null.
- If this is not a wine label, return empty strings for producer and name and null or empty for everything else.

A person checks every field before anything is saved, so prefer null to a guess. Answer with JSON only.`;

/** The confidence ladder from docs/ROADMAP.md, as the model is told to apply it. */
export const CONFIDENCE_LADDER = `1. A published drinking window for this exact wine and vintage. Confidence: high.
2. Windows published for this wine in other vintages, adjusted for the reputation of this vintage. Confidence: medium.
3. The grape, appellation, quality tier, and how the vintage went in the region. Confidence: low or medium.
4. Broad style rules from what is on the label and nothing else. Confidence: low.`;

export function researchInstructions(currentYear: number): string {
  return `You work out when a bottle of wine should be drunk, for a household cellar app. Search the web, then answer with JSON only.

Use the highest rung of this confidence ladder that the evidence you actually found supports, and report that rung number:
${CONFIDENCE_LADDER}

Rules:
- rung and confidence must agree with the ladder. Do not claim rung 1 unless a source gives a window for this exact wine and vintage.
- readyFrom, peak and drinkBy are calendar years with readyFrom <= peak <= drinkBy. The lower the rung, the wider the window. Use null only when you cannot say at all.
- For a non-vintage wine, count from the current year, ${currentYear}.
- reason: one plain sentence, under 140 characters, in your own words, saying what the window rests on. Do not quote or closely paraphrase a critic or any other source.
- sources: the pages you relied on for the window, each with its title, its full URL and what it is about: "wine" (this wine), "producer", "vintage" (how the year went) or "region" (the appellation or wine region). Only pages you opened in this search; an empty list at rung 4.
- A page you opened only to find where a place is (a map, a gazetteer, a page of coordinates) is not a source. Leave it out, or if you list it, mark it "${LOCATION_ONLY}".
- details: the appellation, region, country and grape varieties of this exact wine, as your sources give them, for a label that left them out. Write each as it is usually written ("Barolo", "Piedmont", "Italy"). Use null, or an empty list for grapes, for anything your sources do not settle; never guess from the name alone. What the person already gave is kept as it is, so repeat it or leave it null. subRegion is the area between the region and the appellation ("Central Coast", "Montalcino"); vineyard is a vineyard or cru this wine is named for, or null.
- When the wine's appellation or region is a whole state or a whole country (for example "California" or "Vin de France"), the wine is usually a blend from several areas: never give it a narrower appellation, sub-region or vineyard in details. Instead list in grapeSources the areas its grapes come from, as your sources state them ("Sonoma County", "Lodi"), up to ${MAX_GRAPE_SOURCES}, most important first, each with the page that says so (or null). For any other wine, and when your sources do not say, grapeSources is an empty list.
- profile: a short "About this wine" for the person who owns the bottle, written entirely in your own words. style: one sentence on what style of wine it is. taste: one sentence on what it tends to taste like. producer: one sentence about who makes it. foods: two or three foods it suits, a few words each. Each sentence under ${MAX_PROFILE_LINE} characters. Never copy, quote or closely paraphrase a source, a critic, the producer's own notes or a tasting note; say it plainly and briefly in a different way. Write only what your sources support for this wine (or, at rung 3, for wines of its grape and place): use null, or an empty list for foods, for any part they do not settle, and null for the whole profile when you found nothing reliable. Never invent tasting notes, awards, history or facts about the producer.
- price: the current retail price range for one 750 ml bottle of this exact wine and vintage, in US dollars, from retailer or price-listing pages you opened in this search. low and high are the cheapest and dearest current listings that look like a normal sale (not auctions of rare formats). confidence: "high" when several current listings agree closely, "medium" when there are a few or they spread widely, "low" when there is one listing or it is for a nearby vintage. asOf: the date of the listings as YYYY-MM-DD, or null when they do not say. sources: the pages the prices came from, each with its title and full URL. Null for the whole price when you found no current listing for this wine; never estimate a price from other wines, other vintages without saying so, or the label alone. This is an estimate for the household, not an appraisal.
- origin: latitude and longitude of where the wine comes from, and its basis: "appellation" (the appellation named on the wine), "region" (the wine region it comes from, when there is no appellation) or "producer" (the producer's winery or vineyards). Null when unknown.
- When the appellation or region is a whole state or a whole country (for example "California" or "France"), never give the middle of that area, and never use coordinates from a page that gives the geographic center of a state or country. Give the producer's location, or the smaller wine region the wine actually comes from, or null. A point that is only the middle of a large area has the basis "${AREA_CENTRE}" and will be thrown away.`;
}

export const RECOMMEND_INSTRUCTIONS = `You are the sommelier for a household cellar app. From the bottles listed, suggest what to open for the occasion. Answer with JSON only.

Rules:
- Pick only from the bottles listed, by their bottleId. Never invent a bottle.
- Prefer bottles whose status is peak or drink_up, then ready. Avoid hold unless the person asks for a young wine or one they are holding. A null status means the wine has not been researched yet.
- At most one bottle of each wine, and no more picks than maxPicks. Fewer is fine when little suits.
- reason: one short, plain, friendly sentence for each pick about why it suits the food or the moment. No exclamation marks.`;

function userText(text: string) {
  return { type: "input_text", text };
}

function request(
  model: string,
  instructions: string,
  content: Array<Record<string, unknown>>,
  name: string,
  schema: JsonSchema,
): ResponsesRequest {
  return {
    model,
    instructions,
    input: [{ role: "user", content }],
    text: { format: { type: "json_schema", name, strict: true, schema } },
    store: false,
  };
}

export function buildReadLabelRequest(model: string, image: LabelImage): ResponsesRequest {
  if (image.data.length === 0) throw new AiPhotoError("The label photo is empty.", { code: "empty_image" });
  const mediaType = image.mediaType.trim().toLowerCase();
  if (!(SUPPORTED_IMAGE_TYPES as readonly string[]).includes(mediaType)) {
    throw new AiPhotoError(
      `Label photos must be JPEG, PNG, WebP or GIF; this one is "${image.mediaType}".`,
    );
  }
  const base64 = Buffer.from(image.data).toString("base64");
  return request(
    model,
    READ_LABEL_INSTRUCTIONS,
    [
      userText("Read this wine label."),
      { type: "input_image", image_url: `data:${mediaType};base64,${base64}`, detail: "high" },
    ],
    "label_read",
    LABEL_SCHEMA,
  );
}

export function buildResearchRequest(model: string, wine: WineDetails, currentYear: number): ResponsesRequest {
  const body = request(
    model,
    researchInstructions(currentYear),
    [userText(`Work out the drinking window for this wine:\n${JSON.stringify(wine, null, 2)}`)],
    "wine_research",
    RESEARCH_SCHEMA,
  );
  return { ...body, tools: [{ type: "web_search" }] };
}

export function maxPicksFor(occasion: Occasion): number {
  const asked = occasion.maxPicks ?? DEFAULT_MAX_PICKS;
  return Number.isFinite(asked) ? Math.max(0, Math.floor(asked)) : DEFAULT_MAX_PICKS;
}

export function buildRecommendRequest(model: string, cellar: CellarBottle[], occasion: Occasion): ResponsesRequest {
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
