import type { Occasion } from "@/lib/ai/types";

/**
 * What a person types to ask "what should we open?": the occasion, how many
 * people, and the menu. Checked here for both the form and the route. No
 * database in this file, so the screen can import it.
 */

/** Long enough for a full menu, short enough to stay a question. */
export const OCCASION_TEXT_MAX = 500;
export const GUESTS_RANGE = { min: 1, max: 99 } as const;

export type OccasionField = "description" | "guests" | "menu";
export type OccasionFieldErrors = Partial<Record<OccasionField, string>>;

export type ParsedOccasion = { ok: true; occasion: Occasion } | { ok: false; errors: OccasionFieldErrors };

const text = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/** Reads `{ description, guests, menu }` as typed or as sent; guests and menu may be left out. */
export function parseOccasion(input: unknown): ParsedOccasion {
  const fields = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const errors: OccasionFieldErrors = {};

  const description = text(fields.description);
  if (description === "") errors.description = "Say what the occasion is.";
  else if (description.length > OCCASION_TEXT_MAX) errors.description = `Keep it under ${OCCASION_TEXT_MAX} characters.`;

  const menu = text(fields.menu);
  if (menu.length > OCCASION_TEXT_MAX) errors.menu = `Keep it under ${OCCASION_TEXT_MAX} characters.`;

  let guests: number | undefined;
  const asked = typeof fields.guests === "string" ? fields.guests.trim() : fields.guests;
  if (asked !== undefined && asked !== null && asked !== "") {
    const count = typeof asked === "number" ? asked : typeof asked === "string" && /^\d+$/.test(asked) ? Number(asked) : NaN;
    if (Number.isInteger(count) && count >= GUESTS_RANGE.min && count <= GUESTS_RANGE.max) guests = count;
    else errors.guests = `A whole number from ${GUESTS_RANGE.min} to ${GUESTS_RANGE.max}, or leave it empty.`;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    occasion: { description, ...(guests === undefined ? {} : { guests }), ...(menu === "" ? {} : { menu }) },
  };
}
