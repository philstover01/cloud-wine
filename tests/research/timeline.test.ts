import { describe, expect, it } from "vitest";
import { windowTimeline } from "@/lib/research/timeline";

const MID_2026 = new Date(2026, 6, 2);

describe("windowTimeline", () => {
  it("has nothing to draw for a window with no dates", () => {
    expect(windowTimeline({ readyFrom: null, peak: null, drinkBy: null }, MID_2026)).toBeNull();
  });

  it("runs from the start of the ready-from year to the end of the drink-by year, with a year of air either side", () => {
    const line = windowTimeline({ readyFrom: 2027, peak: 2030, drinkBy: 2034 }, MID_2026)!;
    // 2025 to 2036: eleven years across the line.
    expect([line.fromYear, line.toYear]).toEqual([2025, 2036]);
    expect(line.span).toEqual({ start: (2 / 11) * 100, end: (10 / 11) * 100, openStart: false, openEnd: false });
    expect(line.peak).toBeCloseTo((5.5 / 11) * 100);
    // Half-way through 2026.
    expect(line.today).toBeGreaterThan((1.45 / 11) * 100);
    expect(line.today).toBeLessThan((1.55 / 11) * 100);
  });

  it("puts today before the window for a wine to hold, inside it when ready, and after it once past", () => {
    const window = { readyFrom: 2027, peak: 2030, drinkBy: 2034 };
    const hold = windowTimeline(window, new Date(2024, 2, 1))!;
    expect(hold.today).toBeLessThan(hold.span!.start);
    const ready = windowTimeline(window, new Date(2029, 2, 1))!;
    expect(ready.today).toBeGreaterThan(ready.span!.start);
    expect(ready.today).toBeLessThan(ready.span!.end);
    const past = windowTimeline(window, new Date(2050, 2, 1))!;
    expect(past.today).toBeGreaterThan(past.span!.end);
    expect(past.toYear).toBe(2052);
  });

  it("keeps a wine inside its window on the last day of the drink-by year", () => {
    const line = windowTimeline({ readyFrom: 2020, peak: 2023, drinkBy: 2026 }, new Date(2026, 11, 31, 23, 0))!;
    expect(line.today).toBeLessThan(line.span!.end);
  });

  it("keeps every mark on the line", () => {
    for (const today of [new Date(1990, 0, 1), new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59), new Date(2100, 5, 5)]) {
      const line = windowTimeline({ readyFrom: 2025, peak: 2025, drinkBy: 2027 }, today)!;
      for (const mark of [line.today, line.peak!, line.span!.start, line.span!.end]) {
        expect(mark).toBeGreaterThan(0);
        expect(mark).toBeLessThan(100);
      }
    }
  });

  it("leaves a side open when that date is not known", () => {
    const noStart = windowTimeline({ readyFrom: null, peak: 2030, drinkBy: 2034 }, MID_2026)!;
    expect(noStart.span).toMatchObject({ start: 0, openStart: true, openEnd: false });
    const noEnd = windowTimeline({ readyFrom: 2027, peak: null, drinkBy: null }, MID_2026)!;
    expect(noEnd.span).toMatchObject({ end: 100, openStart: false, openEnd: true });
    expect(noEnd.peak).toBeNull();
    const peakOnly = windowTimeline({ readyFrom: null, peak: 2030, drinkBy: null }, MID_2026)!;
    expect(peakOnly.span).toBeNull();
    expect(peakOnly.peak).not.toBeNull();
  });
});
