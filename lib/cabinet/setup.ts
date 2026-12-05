import { LIMITS, type RowShape, type Slot } from "./layout";

/**
 * Checks what is typed on the cabinet setup screen, and what is sent to the
 * cabinet routes. No database, so the form and the routes share it.
 */

export type SectionInput = { name: string; rows: RowShape[] };
export type SectionErrors = { name?: string; rows?: string };

const whole = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

/** A cabinet's or section's name: trimmed, 1 to 40 characters. */
export function parseName(value: unknown, what: "cabinet" | "rack"): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!name) return { ok: false, error: what === "cabinet" ? "Give the cabinet a name." : "Give it a name, like Left rack." };
  if (name.length > LIMITS.name) return { ok: false, error: `Keep the name to ${LIMITS.name} characters.` };
  return { ok: true, name };
}

/** One row's shape, or null when it is not one the app can hold. */
export function parseRowShape(value: unknown): RowShape | null {
  if (typeof value !== "object" || value === null) return null;
  const { across, depth, bin } = value as Record<string, unknown>;
  if (bin !== undefined && bin !== null) {
    const capacity = whole(bin, 1, LIMITS.bin);
    return capacity === null ? null : { across: 1, depth: 1, bin: capacity };
  }
  const a = whole(across, 1, LIMITS.across);
  const d = whole(depth, 1, LIMITS.depth);
  return a === null || d === null ? null : { across: a, depth: d, bin: null };
}

/** A section as sent: `{ name, rows: [{ across, depth } | { bin }, …] }`, rows from the top. */
export function parseSection(value: unknown): { ok: true; section: SectionInput } | { ok: false; errors: SectionErrors } {
  const body = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const errors: SectionErrors = {};
  const name = parseName(body.name, "rack");
  if (!name.ok) errors.name = name.error;

  const rows: RowShape[] = [];
  if (!Array.isArray(body.rows) || body.rows.length === 0) errors.rows = "Give it at least one row.";
  else if (body.rows.length > LIMITS.rows) errors.rows = `Up to ${LIMITS.rows} rows.`;
  else {
    for (const row of body.rows) {
      const shape = parseRowShape(row);
      if (!shape) {
        errors.rows = `Each row holds 1 to ${LIMITS.across} across and 1 to ${LIMITS.depth} deep, or is a bin of 1 to ${LIMITS.bin}.`;
        break;
      }
      rows.push(shape);
    }
  }
  if (errors.name || errors.rows || !name.ok) return { ok: false, errors };
  return { ok: true, section: { name: name.name, rows } };
}

/** A place as sent: `{ rowId, across, depth }`, with across and depth null (or left out) for a bin. */
export function parsePosition(value: unknown): { rowId: number; slot: Slot } | null {
  if (typeof value !== "object" || value === null) return null;
  const { rowId, across, depth } = value as Record<string, unknown>;
  const row = whole(rowId, 1, Number.MAX_SAFE_INTEGER);
  if (row === null) return null;
  const binPlace = (across === null || across === undefined) && (depth === null || depth === undefined);
  if (binPlace) return { rowId: row, slot: { across: null, depth: null } };
  const a = whole(across, 1, LIMITS.across);
  const d = whole(depth, 1, LIMITS.depth);
  return a === null || d === null ? null : { rowId: row, slot: { across: a, depth: d } };
}
