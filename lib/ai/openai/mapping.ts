/**
 * From a Responses API reply to the seam's typed results.
 *
 * The model is asked for strict JSON, but nothing it returns is trusted:
 * every field is checked, and the confidence ladder and the "only bottles in
 * the cellar" rule are enforced here rather than left to the prompt.
 */
import {
  AiError,
  AiResponseError,
  CONFIDENCE_LEVELS,
  RUNGS,
  WINE_COLOURS,
  type CellarBottle,
  type Confidence,
  type Coordinates,
  type LabelReadResult,
  type Recommendation,
  type ResearchResult,
  type ResearchSource,
  type Rung,
  type WineColour,
} from "../types";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** One line: collapse whitespace and trim. */
function line(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function lineOrNull(value: unknown): string | null {
  return line(value) || null;
}

function isHttpUrl(text: string): boolean {
  try {
    const { protocol } = new URL(text);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export type ResponsesOutput = {
  /** The model's text, which should be the JSON document asked for. */
  text: string;
  /** Pages cited by the web search tool. */
  citations: ResearchSource[];
};

/** Pull the text and web citations out of a Responses API reply. */
export function readResponsesOutput(body: unknown): ResponsesOutput {
  if (!isObject(body)) throw new AiResponseError("OpenAI sent a reply that is not a JSON object.");
  if (isObject(body.error)) {
    throw new AiError(`OpenAI could not answer: ${line(body.error.message) || "no reason given"}`);
  }
  if (body.status === "incomplete" || body.status === "failed") {
    const reason = isObject(body.incomplete_details) ? line(body.incomplete_details.reason) : "";
    throw new AiResponseError(`OpenAI did not finish the answer${reason ? ` (${reason})` : ""}.`);
  }

  let text = "";
  const citations: ResearchSource[] = [];
  for (const item of Array.isArray(body.output) ? body.output : []) {
    if (!isObject(item) || item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (!isObject(part)) continue;
      if (part.type === "refusal") {
        throw new AiError(`OpenAI declined the request: ${line(part.refusal) || "no reason given"}`);
      }
      if (part.type !== "output_text" || typeof part.text !== "string") continue;
      text += part.text;
      for (const note of Array.isArray(part.annotations) ? part.annotations : []) {
        if (isObject(note) && note.type === "url_citation" && typeof note.url === "string") {
          citations.push({ title: line(note.title), url: note.url });
        }
      }
    }
  }
  if (!text.trim()) throw new AiResponseError("OpenAI sent an empty answer.");
  return { text, citations };
}

function parseDocument(text: string): Json {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AiResponseError("OpenAI's answer was not valid JSON.");
  }
  if (!isObject(parsed)) throw new AiResponseError("OpenAI's answer was not a JSON object.");
  return parsed;
}

function year(value: unknown, earliest: number, latest: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= earliest && value <= latest
    ? value
    : null;
}

export function parseLabelRead(text: string, currentYear: number): LabelReadResult {
  const doc = parseDocument(text);
  const colour = typeof doc.colour === "string" ? doc.colour.trim().toLowerCase() : "";
  return {
    producer: line(doc.producer),
    name: line(doc.name),
    // A year that cannot be a vintage is dropped; the person fills it in at the confirm step.
    vintage: year(doc.vintage, 1800, currentYear + 1),
    appellation: lineOrNull(doc.appellation),
    region: lineOrNull(doc.region),
    country: lineOrNull(doc.country),
    grapes: Array.isArray(doc.grapes) ? [...new Set(doc.grapes.map(line).filter(Boolean))] : [],
    colour: (WINE_COLOURS as readonly string[]).includes(colour) ? (colour as WineColour) : null,
    style: lineOrNull(doc.style),
  };
}

/** The confidence each rung of the ladder in docs/ROADMAP.md allows, best first. */
const LADDER: Record<Rung, readonly Confidence[]> = {
  1: ["high"],
  2: ["medium"],
  3: ["medium", "low"],
  4: ["low"],
};

/** The model's confidence when the rung allows it; otherwise the nearest the rung allows. */
export function confidenceForRung(rung: Rung, claimed: Confidence): Confidence {
  const allowed = LADDER[rung];
  if (allowed.includes(claimed)) return claimed;
  // Rung 3 claimed "high" comes down to medium; every other rung allows one level.
  return allowed[0];
}

function origin(value: unknown): Coordinates | null {
  if (!isObject(value)) return null;
  const { lat, lng } = value;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

function sources(listed: unknown, citations: ResearchSource[]): ResearchSource[] {
  const fromDocument = (Array.isArray(listed) ? listed : [])
    .filter(isObject)
    .map((s) => ({ title: line(s.title), url: line(s.url) }));
  const byUrl = new Map<string, ResearchSource>();
  // The model's own list first, then anything else the web search cited.
  for (const candidate of [...fromDocument, ...citations]) {
    const url = candidate.url.trim();
    if (!isHttpUrl(url) || byUrl.has(url)) continue;
    byUrl.set(url, { title: line(candidate.title) || new URL(url).hostname, url });
  }
  return [...byUrl.values()];
}

export function parseResearch(output: ResponsesOutput): ResearchResult {
  const doc = parseDocument(output.text);

  if (!(RUNGS as readonly unknown[]).includes(doc.rung)) {
    throw new AiResponseError("OpenAI's research did not say which rung of the confidence ladder it used.");
  }
  const rung = doc.rung as Rung;
  const claimed = typeof doc.confidence === "string" ? doc.confidence.trim().toLowerCase() : "";
  if (!(CONFIDENCE_LEVELS as readonly string[]).includes(claimed)) {
    throw new AiResponseError("OpenAI's research did not give a confidence level.");
  }
  const reason = line(doc.reason);
  if (!reason) throw new AiResponseError("OpenAI's research did not give a reason.");

  const readyFrom = year(doc.readyFrom, 1800, 2300);
  const peak = year(doc.peak, 1800, 2300);
  const drinkBy = year(doc.drinkBy, 1800, 2300);
  const window = [readyFrom, peak, drinkBy].filter((y): y is number => y !== null);
  if (window.some((y, i) => i > 0 && y < window[i - 1])) {
    throw new AiResponseError("OpenAI's research gave a drinking window with its years out of order.");
  }

  return {
    readyFrom,
    peak,
    drinkBy,
    rung,
    confidence: confidenceForRung(rung, claimed as Confidence),
    reason,
    sources: sources(doc.sources, output.citations),
    origin: origin(doc.origin),
  };
}

/** Only bottles that were passed in, each once, and no more than `maxPicks`. */
export function parseRecommendation(text: string, cellar: CellarBottle[], maxPicks: number): Recommendation {
  const doc = parseDocument(text);
  if (!Array.isArray(doc.picks)) throw new AiResponseError("OpenAI's recommendation had no list of picks.");

  const inCellar = new Set(cellar.map((bottle) => bottle.bottleId));
  const picked = new Set<number>();
  const picks: Recommendation["picks"] = [];
  for (const pick of doc.picks) {
    if (picks.length >= maxPicks) break;
    if (!isObject(pick) || typeof pick.bottleId !== "number") continue;
    if (!inCellar.has(pick.bottleId) || picked.has(pick.bottleId)) continue;
    picked.add(pick.bottleId);
    picks.push({ bottleId: pick.bottleId, reason: line(pick.reason) || "A good match for the occasion." });
  }
  return { picks };
}
