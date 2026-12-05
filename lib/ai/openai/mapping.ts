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
  ORIGIN_BASES,
  RUNGS,
  SOURCE_SUBJECTS,
  WINE_COLOURS,
  type CellarBottle,
  type Confidence,
  type GrapeSource,
  MAX_GRAPE_SOURCES,
  type OriginBasis,
  type ResearchOrigin,
  type LabelReadResult,
  type Recommendation,
  type ResearchDetails,
  type ResearchResult,
  type ResearchSource,
  type Rung,
  type WineColour,
} from "../types";
import { profileFrom } from "../profile";
import { priceFrom } from "../price";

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

/** `{ [field]: text }`, or nothing when there is no text. */
function optionalPlace<K extends "subRegion" | "vineyard">(field: K, text: string | null): Partial<Record<K, string>> {
  return text ? ({ [field]: text } as Record<K, string>) : {};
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
    // Left out when the label does not give them, as on a reply from before they were asked for.
    ...optionalPlace("subRegion", lineOrNull(doc.subRegion)),
    country: lineOrNull(doc.country),
    ...optionalPlace("vineyard", lineOrNull(doc.vineyard)),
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

/**
 * A point is kept only when it is a real place on the map and the model said
 * what it is the location of: the producer, the appellation or the wine
 * region. A point with no such basis (the middle of a state found by search,
 * or no basis at all) is dropped, and the wine waits for a better one.
 */
function origin(value: unknown): ResearchOrigin | null {
  if (!isObject(value)) return null;
  const { lat, lng } = value;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const basis = typeof value.basis === "string" ? value.basis.trim().toLowerCase() : "";
  if (!(ORIGIN_BASES as readonly string[]).includes(basis)) return null;
  return { lat, lng, basis: basis as OriginBasis };
}

// Longer than any place or grape name; the limits the edit form applies (lib/wines/details.ts).
const MAX_DETAIL = 200;
const MAX_GRAPES = 20;

function detail(value: unknown): string | null {
  const text = line(value);
  return text && text.length <= MAX_DETAIL ? text : null;
}

/** The wine's place and grapes as the research found them, or null when it found none of them. */
function details(value: unknown): ResearchDetails | null {
  if (!isObject(value)) return null;
  const grapes: string[] = [];
  for (const entry of Array.isArray(value.grapes) ? value.grapes : []) {
    const grape = detail(entry);
    if (grape && !grapes.some((seen) => seen.toLowerCase() === grape.toLowerCase())) grapes.push(grape);
  }
  const found: ResearchDetails = {
    appellation: detail(value.appellation),
    region: detail(value.region),
    ...optionalPlace("subRegion", detail(value.subRegion)),
    country: detail(value.country),
    ...optionalPlace("vineyard", detail(value.vineyard)),
    grapes: grapes.slice(0, MAX_GRAPES),
  };
  return found.appellation || found.region || found.subRegion || found.country || found.vineyard || found.grapes.length > 0
    ? found
    : null;
}

/**
 * Where the grapes come from: areas by name, each once, with a source only
 * when it is a real web page. At most `MAX_GRAPE_SOURCES`.
 */
export function grapeSourcesFrom(value: unknown): GrapeSource[] {
  const found: GrapeSource[] = [];
  for (const entry of (Array.isArray(value) ? value : []).filter(isObject)) {
    const area = detail(entry.area);
    if (!area || found.some((seen) => seen.area.toLowerCase() === area.toLowerCase())) continue;
    const page = isObject(entry.source) ? entry.source : null;
    const url = page ? line(page.url) : "";
    const source = page && isHttpUrl(url) ? { title: line(page.title) || new URL(url).hostname, url } : null;
    found.push({ area, source });
    if (found.length >= MAX_GRAPE_SOURCES) break;
  }
  return found;
}

/** The same page however its address was written: no fragment, no trailing slash, host in lower case. */
function pageKey(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href.replace(/\/$/, "");
}

// A cited page the model did not list has no stated subject. One that is plainly a page of coordinates is left out.
const COORDINATES_PAGE = /\b(latitude|longitude|lat ?long|coordinates|geohack|geographic cent(er|re))\b/i;

function isCoordinatesPage(title: string, url: string): boolean {
  const { hostname, pathname } = new URL(url);
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // An address that does not decode is judged as written.
  }
  return COORDINATES_PAGE.test(title) || COORDINATES_PAGE.test(`${hostname} ${path}`.replace(/[-_/+.]+/g, " "));
}

/**
 * Sources are pages about the wine, its producer, its vintage or its region.
 * From the model's own list, only entries that say they are about one of
 * those are kept; a page it marked as used for location only is dropped, and
 * stays dropped when the web search cited it too. Other pages the search cited
 * follow, unless they are plainly pages of coordinates.
 */
function sources(listed: unknown, citations: ResearchSource[]): ResearchSource[] {
  const byPage = new Map<string, ResearchSource>();
  const notSources = new Set<string>();
  const titles = new Map<string, string>();
  for (const citation of citations) {
    const url = citation.url.trim();
    if (isHttpUrl(url) && line(citation.title) && !titles.has(pageKey(url))) titles.set(pageKey(url), line(citation.title));
  }

  for (const entry of (Array.isArray(listed) ? listed : []).filter(isObject)) {
    const url = line(entry.url);
    if (!isHttpUrl(url)) continue;
    const key = pageKey(url);
    const about = typeof entry.about === "string" ? entry.about.trim().toLowerCase() : "";
    if (!(SOURCE_SUBJECTS as readonly string[]).includes(about)) {
      notSources.add(key);
      continue;
    }
    if (byPage.has(key)) continue;
    byPage.set(key, { title: line(entry.title) || titles.get(key) || new URL(url).hostname, url });
  }
  // A page listed twice, once as a source and once as location only, is a source.
  for (const key of byPage.keys()) notSources.delete(key);

  for (const citation of citations) {
    const url = citation.url.trim();
    if (!isHttpUrl(url)) continue;
    const key = pageKey(url);
    if (byPage.has(key) || notSources.has(key)) continue;
    const title = line(citation.title);
    if (isCoordinatesPage(title, url)) continue;
    byPage.set(key, { title: title || new URL(url).hostname, url });
  }
  return [...byPage.values()];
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

  const grapeSources = grapeSourcesFrom(doc.grapeSources);
  return {
    readyFrom,
    peak,
    drinkBy,
    rung,
    confidence: confidenceForRung(rung, claimed as Confidence),
    reason,
    sources: sources(doc.sources, output.citations),
    origin: origin(doc.origin),
    details: details(doc.details),
    ...(grapeSources.length > 0 ? { grapeSources } : {}),
    // Checked part by part; null when nothing in it can be kept (lib/ai/profile.ts).
    profile: profileFrom(doc.profile),
    // Null unless it is a range in order with at least one real page behind it (lib/ai/price.ts).
    price: priceFrom(doc.price),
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
