import { WINE_COLOURS, type WineColour, type WineDetails } from "@/lib/ai/types";

/**
 * Checks wine details that a person has confirmed, before anything is saved.
 * Shared by the confirm screen and the route behind it, so both say the same
 * thing about the same mistake.
 */

export const OLDEST_VINTAGE = 1800;
const MAX_TEXT = 200;
const MAX_GRAPES = 20;

export type WineField = keyof WineDetails;
export type WineFieldErrors = Partial<Record<WineField, string>>;

export type ParsedWineDetails =
  | { ok: true; wine: WineDetails }
  | { ok: false; errors: WineFieldErrors };

export type ParseWineOptions = {
  /** The latest vintage accepted is this year plus one. Defaults to the current year. */
  currentYear?: number;
};

function requiredText(value: unknown, missing: string): { value: string } | { error: string } {
  if (typeof value !== "string" || value.trim() === "") return { error: missing };
  const text = value.trim();
  return text.length > MAX_TEXT ? { error: `Keep this under ${MAX_TEXT} characters.` } : { value: text };
}

function optionalText(value: unknown): { value: string | null } | { error: string } {
  if (value === null || value === undefined) return { value: null };
  if (typeof value !== "string") return { error: "This should be text." };
  const text = value.trim();
  if (text.length > MAX_TEXT) return { error: `Keep this under ${MAX_TEXT} characters.` };
  return { value: text === "" ? null : text };
}

export function parseWineDetails(input: unknown, options: ParseWineOptions = {}): ParsedWineDetails {
  const latest = (options.currentYear ?? new Date().getFullYear()) + 1;
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const errors: WineFieldErrors = {};

  const producer = requiredText(raw.producer, "Add the producer.");
  if ("error" in producer) errors.producer = producer.error;

  const name = requiredText(raw.name, "Add the wine's name.");
  if ("error" in name) errors.name = name.error;

  // Null is a deliberate "non-vintage". A missing vintage is a mistake.
  let vintage: number | null = null;
  if (raw.vintage === null) {
    vintage = null;
  } else if (typeof raw.vintage !== "number" || !Number.isInteger(raw.vintage)) {
    errors.vintage = "Add the vintage as a year, or mark the wine non-vintage.";
  } else if (raw.vintage < OLDEST_VINTAGE || raw.vintage > latest) {
    errors.vintage = `The vintage should be a year between ${OLDEST_VINTAGE} and ${latest}.`;
  } else {
    vintage = raw.vintage;
  }

  const texts: Partial<Record<"appellation" | "region" | "subRegion" | "country" | "vineyard" | "style", string | null>> = {};
  for (const field of ["appellation", "region", "subRegion", "country", "vineyard", "style"] as const) {
    const parsed = optionalText(raw[field]);
    if ("error" in parsed) errors[field] = parsed.error;
    else texts[field] = parsed.value;
  }
  // The sub-region and the vineyard came later: a sender that does not know them leaves them as they are.
  const deeper = {
    ...("subRegion" in raw ? { subRegion: texts.subRegion ?? null } : {}),
    ...("vineyard" in raw ? { vineyard: texts.vineyard ?? null } : {}),
  };

  let grapes: string[] = [];
  if (raw.grapes !== undefined && raw.grapes !== null) {
    if (!Array.isArray(raw.grapes) || raw.grapes.some((g) => typeof g !== "string")) {
      errors.grapes = "List the grapes as text.";
    } else {
      const seen = new Set<string>();
      for (const grape of raw.grapes as string[]) {
        const text = grape.trim();
        if (text === "" || seen.has(text.toLowerCase())) continue;
        seen.add(text.toLowerCase());
        grapes.push(text);
      }
      if (grapes.length > MAX_GRAPES || grapes.some((g) => g.length > MAX_TEXT)) {
        errors.grapes = `List up to ${MAX_GRAPES} grapes.`;
        grapes = [];
      }
    }
  }

  let colour: WineColour | null = null;
  if (raw.colour !== null && raw.colour !== undefined && raw.colour !== "") {
    if (WINE_COLOURS.includes(raw.colour as WineColour)) colour = raw.colour as WineColour;
    else errors.colour = "Choose red, white, rosé or orange.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    wine: {
      producer: (producer as { value: string }).value,
      name: (name as { value: string }).value,
      vintage,
      appellation: texts.appellation ?? null,
      region: texts.region ?? null,
      ...deeper,
      country: texts.country ?? null,
      grapes,
      colour,
      style: texts.style ?? null,
    },
  };
}
