import { describe, expect, it } from "vitest";
import { ADD_RANGE, CELLAR_RANGE, MAX_ADD_QUANTITY, MAX_CELLAR_QUANTITY, parseQuantity } from "@/lib/wines/quantity";

describe("a number of bottles", () => {
  it.each([
    [1, 1],
    [12, 12],
    ["3", 3],
    [" 24 ", 24],
    ["007", 7],
    [MAX_ADD_QUANTITY, MAX_ADD_QUANTITY],
  ])("accepts %j when adding", (input, quantity) => {
    expect(parseQuantity(input, ADD_RANGE)).toEqual({ ok: true, quantity });
  });

  it.each([
    ["", "Say how many bottles."],
    ["   ", "Say how many bottles."],
    ["two", "Give the number of bottles as a whole number."],
    ["3 bottles", "Give the number of bottles as a whole number."],
    ["1.5", "Give the number of bottles as a whole number."],
    ["-1", "Give the number of bottles as a whole number."],
    ["1e3", "Give the number of bottles as a whole number."],
    [1.5, "Give the number of bottles as a whole number."],
    [Number.NaN, "Give the number of bottles as a whole number."],
    [Number.POSITIVE_INFINITY, "Give the number of bottles as a whole number."],
    [null, "Give the number of bottles as a whole number."],
    [undefined, "Give the number of bottles as a whole number."],
    [true, "Give the number of bottles as a whole number."],
    [[2], "Give the number of bottles as a whole number."],
    [0, "Add at least one bottle."],
    ["0", "Add at least one bottle."],
    [-3, "Add at least one bottle."],
    [MAX_ADD_QUANTITY + 1, `That is a lot of bottles. Keep this to ${MAX_ADD_QUANTITY} or fewer.`],
    ["1234567", "Give the number of bottles as a whole number."],
  ])("refuses %j when adding", (input, error) => {
    expect(parseQuantity(input, ADD_RANGE)).toEqual({ ok: false, error });
  });

  it("lets the cellar count of a wine be none, up to its own limit", () => {
    expect(parseQuantity("0", CELLAR_RANGE)).toEqual({ ok: true, quantity: 0 });
    expect(parseQuantity(MAX_CELLAR_QUANTITY, CELLAR_RANGE)).toEqual({ ok: true, quantity: MAX_CELLAR_QUANTITY });
    expect(parseQuantity(MAX_CELLAR_QUANTITY + 1, CELLAR_RANGE)).toEqual({
      ok: false,
      error: `That is a lot of bottles. Keep this to ${MAX_CELLAR_QUANTITY} or fewer.`,
    });
    expect(parseQuantity(-1, CELLAR_RANGE)).toEqual({ ok: false, error: "This cannot be less than 0." });
  });
});
