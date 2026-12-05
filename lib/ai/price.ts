/**
 * The estimated retail price that research returns: checking what a provider
 * sent. A price with no source behind it is not kept, so a wine with no
 * reliable price shows "No price found" rather than a guess.
 *
 * No network and no database; the OpenAI mapping, the pipeline and the
 * screens can all use it.
 */
import { CONFIDENCE_LEVELS, type Confidence, type PriceEstimate, type ResearchSource } from "./types";

/** The highest price per bottle kept, in US dollars. Anything above it is taken to be a mistake. */
export const MAX_BOTTLE_PRICE = 100_000;
/** Most price sources kept. */
export const MAX_PRICE_SOURCES = 5;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const line = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

function webPage(value: unknown): ResearchSource | null {
  if (!isObject(value)) return null;
  const url = line(value.url);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return { title: line(value.title) || parsed.hostname, url };
  } catch {
    return null;
  }
}

/** Whole dollars, or null for anything that is not a price a bottle could have. */
function dollars(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > MAX_BOTTLE_PRICE) return null;
  return Math.max(1, Math.round(value));
}

/** "2026-12-04" when it is a real calendar day, otherwise null. */
export function calendarDay(value: unknown): string | null {
  const text = line(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : null;
}

/**
 * A price estimate as the app keeps it, or null. Null when the range is not
 * two prices in order, when the confidence is not high, medium or low, or when
 * no real web page backs it. Prices are rounded to whole dollars; sources are
 * deduplicated and at most `MAX_PRICE_SOURCES` are kept.
 */
export function priceFrom(value: unknown): PriceEstimate | null {
  if (!isObject(value)) return null;
  const low = dollars(value.low);
  const high = dollars(value.high);
  if (low === null || high === null || low > high) return null;
  const confidence = line(value.confidence).toLowerCase();
  if (!(CONFIDENCE_LEVELS as readonly string[]).includes(confidence)) return null;

  const sources: ResearchSource[] = [];
  for (const entry of Array.isArray(value.sources) ? value.sources : []) {
    const page = webPage(entry);
    if (page && !sources.some((seen) => seen.url === page.url)) sources.push(page);
    if (sources.length >= MAX_PRICE_SOURCES) break;
  }
  if (sources.length === 0) return null;

  return { low, high, confidence: confidence as Confidence, sources, asOf: calendarDay(value.asOf) };
}
