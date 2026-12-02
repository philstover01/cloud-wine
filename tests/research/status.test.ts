import { describe, expect, it } from "vitest";
import { DRINK_STATUSES } from "@/lib/ai/types";
import { drinkStatus } from "@/lib/research/status";

/** The status on a day in the middle of the given year. */
const inYear = (window: { readyFrom: number | null; peak: number | null; drinkBy: number | null }, year: number) =>
  drinkStatus(window, new Date(year, 5, 15));

describe("drinkStatus", () => {
  // Ready from 2026, peak 2030, drink by 2036.
  const long = { readyFrom: 2026, peak: 2030, drinkBy: 2036 };

  it.each([
    [2020, "hold"],
    [2025, "hold"], // the last year before the window opens
    [2026, "ready"], // the window opens
    [2028, "ready"],
    [2029, "peak"], // a year before the peak year
    [2030, "peak"],
    [2031, "peak"], // a year after it
    [2032, "ready"],
    [2034, "ready"],
    [2035, "drink_up"], // the year before the last, with the peak behind
    [2036, "drink_up"], // the last year of the window
    [2037, "past"], // the window has closed
    [2050, "past"],
  ] as const)("a long window in %i is %s", (year, status) => {
    expect(inYear(long, year)).toBe(status);
  });

  it("changes on 1 January, not before", () => {
    expect(drinkStatus(long, new Date(2025, 11, 31, 23, 59, 59))).toBe("hold");
    expect(drinkStatus(long, new Date(2026, 0, 1, 0, 0, 0))).toBe("ready");
    expect(drinkStatus(long, new Date(2036, 11, 31, 23, 59, 59))).toBe("drink_up");
    expect(drinkStatus(long, new Date(2037, 0, 1, 0, 0, 0))).toBe("past");
  });

  it.each([
    [2025, "hold"],
    [2026, "peak"],
    [2027, "peak"], // the year before the last is still the peak year
    [2028, "drink_up"],
    [2029, "past"],
  ] as const)("a short window (2026, 2027, 2028) in %i is %s", (year, status) => {
    expect(inYear({ readyFrom: 2026, peak: 2027, drinkBy: 2028 }, year)).toBe(status);
  });

  it("the last year is Drink up even when it is also the peak year", () => {
    const window = { readyFrom: 2024, peak: 2030, drinkBy: 2030 };
    expect(inYear(window, 2029)).toBe("peak");
    expect(inYear(window, 2030)).toBe("drink_up");
    expect(inYear(window, 2031)).toBe("past");
  });

  it("a window of a single year: Hold, Drink up, Past", () => {
    const window = { readyFrom: 2026, peak: 2026, drinkBy: 2026 };
    expect(inYear(window, 2025)).toBe("hold");
    expect(inYear(window, 2026)).toBe("drink_up");
    expect(inYear(window, 2027)).toBe("past");
  });

  it("Hold wins over Peak when the peak year is the first year of the window", () => {
    const window = { readyFrom: 2028, peak: 2028, drinkBy: 2034 };
    expect(inYear(window, 2027)).toBe("hold");
    expect(inYear(window, 2028)).toBe("peak");
  });

  describe("with dates missing", () => {
    it("no dates at all: nothing to say", () => {
      expect(inYear({ readyFrom: null, peak: null, drinkBy: null }, 2026)).toBeNull();
    });

    it("no drink-by year: never Drink up or Past", () => {
      const window = { readyFrom: 2026, peak: 2030, drinkBy: null };
      expect(inYear(window, 2025)).toBe("hold");
      expect(inYear(window, 2026)).toBe("ready");
      expect(inYear(window, 2031)).toBe("peak");
      expect(inYear(window, 2032)).toBe("ready");
      expect(inYear(window, 2090)).toBe("ready");
    });

    it("no ready-from year: never Hold", () => {
      const window = { readyFrom: null, peak: 2030, drinkBy: 2036 };
      expect(inYear(window, 2000)).toBe("ready");
      expect(inYear(window, 2029)).toBe("peak");
      expect(inYear(window, 2037)).toBe("past");
    });

    it("no peak year: never Peak, and the last two years are Drink up", () => {
      const window = { readyFrom: 2026, peak: null, drinkBy: 2030 };
      expect(inYear(window, 2026)).toBe("ready");
      expect(inYear(window, 2028)).toBe("ready");
      expect(inYear(window, 2029)).toBe("drink_up");
      expect(inYear(window, 2030)).toBe("drink_up");
      expect(inYear(window, 2031)).toBe("past");
    });

    it("only a drink-by year", () => {
      const window = { readyFrom: null, peak: null, drinkBy: 2028 };
      expect(inYear(window, 2026)).toBe("ready");
      expect(inYear(window, 2027)).toBe("drink_up");
      expect(inYear(window, 2029)).toBe("past");
    });
  });

  it("is pure: the same window and day always give the same status, and nothing is changed", () => {
    const window = Object.freeze({ ...long });
    const day = new Date(2030, 0, 1);
    const before = day.getTime();
    expect(drinkStatus(window, day)).toBe(drinkStatus(window, day));
    expect(day.getTime()).toBe(before);
  });

  it("every status can be reached, and only those", () => {
    const seen = new Set<string>();
    for (let year = 2020; year <= 2040; year++) seen.add(inYear(long, year)!);
    expect([...seen].sort()).toEqual([...DRINK_STATUSES].sort());
  });
});
