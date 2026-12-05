import { describe, expect, it } from "vitest";
import { windowChangeLine } from "@/lib/research/window-change";

const was = { readyFrom: 2026, peak: 2027, drinkBy: 2028 };

describe("what new research changed about the window", () => {
  it("names one date that moved", () => {
    expect(windowChangeLine(was, { ...was, drinkBy: 2029 })).toBe("Drink by moved from 2028 to 2029.");
  });

  it("lists several in one line, in window order", () => {
    expect(windowChangeLine(was, { readyFrom: 2025, peak: 2027, drinkBy: 2030 })).toBe(
      "Ready from moved from 2026 to 2025; drink by moved from 2028 to 2030.",
    );
  });

  it("says when nothing moved", () => {
    expect(windowChangeLine(was, { ...was })).toBe("The research is in. The dates did not change.");
  });

  it("handles a date that appears or is no longer given", () => {
    expect(windowChangeLine({ ...was, peak: null }, { ...was, drinkBy: null })).toBe(
      "At its best is now 2027; drink by is no longer given (it was 2028).",
    );
  });

  it("says when a person's own date stays", () => {
    expect(windowChangeLine(was, { ...was, drinkBy: 2029 }, { drinkBy: true })).toBe(
      "Drink by moved from 2028 to 2029, but your own date stays.",
    );
  });

  it("keeps it short for a first research", () => {
    expect(windowChangeLine(null, was)).toBe("The research is in.");
    expect(windowChangeLine(was, null)).toBe("The research is in.");
  });
});
