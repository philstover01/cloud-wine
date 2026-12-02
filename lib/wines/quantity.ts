/**
 * Checks a number of bottles that a person typed, before anything is saved.
 * Shared by the forms and the routes behind them. No Node imports here.
 */

/** The most bottles that can be added by hand in one go. */
export const MAX_ADD_QUANTITY = 99;
/** The most bottles of one wine the cellar count can be set to. */
export const MAX_CELLAR_QUANTITY = 999;

export type QuantityRange = { min: number; max: number };

/** Adding by hand: at least one bottle. */
export const ADD_RANGE: QuantityRange = { min: 1, max: MAX_ADD_QUANTITY };
/** Correcting the count of a wine already on the list: none is allowed. */
export const CELLAR_RANGE: QuantityRange = { min: 0, max: MAX_CELLAR_QUANTITY };

export type ParsedQuantity = { ok: true; quantity: number } | { ok: false; error: string };

/**
 * Accepts a whole number, or text that is only digits ("3", " 12 "). Anything
 * else (blank, "two", 1.5, -1, "3 bottles") is a mistake, named in plain words.
 */
export function parseQuantity(input: unknown, range: QuantityRange): ParsedQuantity {
  let quantity: number;
  if (typeof input === "number") {
    quantity = input;
  } else if (typeof input === "string" && /^\d{1,6}$/.test(input.trim())) {
    quantity = Number(input.trim());
  } else if (typeof input === "string" && input.trim() === "") {
    return { ok: false, error: "Say how many bottles." };
  } else {
    return { ok: false, error: "Give the number of bottles as a whole number." };
  }

  if (!Number.isInteger(quantity)) {
    return { ok: false, error: "Give the number of bottles as a whole number." };
  }
  if (quantity < range.min) {
    return { ok: false, error: range.min === 1 ? "Add at least one bottle." : `This cannot be less than ${range.min}.` };
  }
  if (quantity > range.max) {
    return { ok: false, error: `That is a lot of bottles. Keep this to ${range.max} or fewer.` };
  }
  return { ok: true, quantity };
}
