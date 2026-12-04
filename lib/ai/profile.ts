/**
 * The "About this wine" profile: checking what a provider sent, and telling
 * whether a profile copies text it was written from.
 *
 * No network and no database; the OpenAI mapping, the stub's tests and the
 * screens can all use it.
 */
import { MAX_PROFILE_FOODS, type WineProfile } from "./types";

/** Longest line kept for style, taste or producer. Longer text is dropped, not cut. */
export const MAX_PROFILE_LINE = 240;
/** Longest food kept. */
export const MAX_PROFILE_FOOD = 60;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function line(value: unknown, max: number): string | null {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text && text.length <= max ? text : null;
}

/**
 * A profile as the app keeps it, or null when there is nothing in it. Each
 * part is checked on its own: a line that is too long or not text is dropped,
 * foods are deduplicated and at most `MAX_PROFILE_FOODS` are kept.
 */
export function profileFrom(value: unknown): WineProfile | null {
  if (!isObject(value)) return null;
  const foods: string[] = [];
  for (const entry of Array.isArray(value.foods) ? value.foods : []) {
    const food = line(entry, MAX_PROFILE_FOOD);
    if (food && !foods.some((seen) => seen.toLowerCase() === food.toLowerCase())) foods.push(food);
  }
  const profile: WineProfile = {
    style: line(value.style, MAX_PROFILE_LINE),
    taste: line(value.taste, MAX_PROFILE_LINE),
    producer: line(value.producer, MAX_PROFILE_LINE),
    foods: foods.slice(0, MAX_PROFILE_FOODS),
  };
  return hasProfile(profile) ? profile : null;
}

/** True when the profile says anything at all. */
export function hasProfile(profile: WineProfile | null | undefined): profile is WineProfile {
  return Boolean(profile && (profile.style || profile.taste || profile.producer || profile.foods.length > 0));
}

/** Words in lower case, without punctuation or accents. */
function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** How many words in a row a profile may share with a source before it counts as copied. */
export const COPIED_RUN = 6;

/**
 * True when `text` repeats `COPIED_RUN` or more words in a row from `source`,
 * ignoring case, punctuation and accents. Short text that matches the source
 * as a whole counts too.
 */
export function copiesText(text: string, source: string, run: number = COPIED_RUN): boolean {
  const mine = words(text);
  const theirs = words(source);
  if (mine.length === 0 || theirs.length === 0) return false;
  if (mine.length < run) return ` ${theirs.join(" ")} `.includes(` ${mine.join(" ")} `) && mine.length >= 3;
  const seen = new Set<string>();
  for (let i = 0; i + run <= theirs.length; i += 1) seen.add(theirs.slice(i, i + run).join(" "));
  for (let i = 0; i + run <= mine.length; i += 1) {
    if (seen.has(mine.slice(i, i + run).join(" "))) return true;
  }
  return false;
}

/** The parts of a profile that copy any of the source texts: "style", "taste", "producer" or "foods". */
export function copiedParts(profile: WineProfile, sources: readonly string[]): string[] {
  const parts: Array<[string, string]> = [
    ["style", profile.style ?? ""],
    ["taste", profile.taste ?? ""],
    ["producer", profile.producer ?? ""],
    ["foods", profile.foods.join(", ")],
  ];
  return parts.filter(([, text]) => text && sources.some((source) => copiesText(text, source))).map(([part]) => part);
}
