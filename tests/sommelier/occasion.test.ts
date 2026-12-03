import { describe, expect, it } from "vitest";
import { OCCASION_TEXT_MAX, parseOccasion } from "@/lib/sommelier/occasion";

describe("parseOccasion", () => {
  it("takes the occasion alone", () => {
    expect(parseOccasion({ description: "  Friday   dinner " })).toEqual({
      ok: true,
      occasion: { description: "Friday dinner" },
    });
  });

  it("takes guests as typed or as a number, and the menu", () => {
    expect(parseOccasion({ description: "Dinner", guests: " 6 ", menu: "Roast lamb,\nthen cheese" })).toEqual({
      ok: true,
      occasion: { description: "Dinner", guests: 6, menu: "Roast lamb, then cheese" },
    });
    expect(parseOccasion({ description: "Dinner", guests: 12, menu: "  " })).toEqual({
      ok: true,
      occasion: { description: "Dinner", guests: 12 },
    });
    expect(parseOccasion({ description: "Dinner", guests: null })).toEqual({ ok: true, occasion: { description: "Dinner" } });
  });

  it("asks for the occasion", () => {
    for (const input of [null, "dinner", {}, { description: "   " }, { description: 7 }]) {
      expect(parseOccasion(input)).toEqual({ ok: false, errors: { description: "Say what the occasion is." } });
    }
  });

  it("turns down guests that are not a whole number in range", () => {
    for (const guests of ["0", "100", "four", "2.5", "-3", 0, 1.5, 1000, true, [4]]) {
      const parsed = parseOccasion({ description: "Dinner", guests });
      expect(parsed.ok, String(guests)).toBe(false);
      if (!parsed.ok) expect(parsed.errors).toEqual({ guests: "A whole number from 1 to 99, or leave it empty." });
    }
  });

  it("caps the length of both texts", () => {
    const long = "x".repeat(OCCASION_TEXT_MAX + 1);
    expect(parseOccasion({ description: "x".repeat(OCCASION_TEXT_MAX) }).ok).toBe(true);
    expect(parseOccasion({ description: long, menu: long })).toEqual({
      ok: false,
      errors: { description: "Keep it under 500 characters.", menu: "Keep it under 500 characters." },
    });
  });
});
