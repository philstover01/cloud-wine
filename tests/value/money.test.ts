// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_PAID_DOLLARS, PAID_ERROR, formatCents, formatDollars, paidFieldText, parsePaid, rangeText } from "@/lib/value/money";

describe("parsePaid", () => {
  it("reads what one bottle cost as typed, in cents", () => {
    expect(parsePaid("24")).toEqual({ ok: true, cents: 2400 });
    expect(parsePaid("24.5")).toEqual({ ok: true, cents: 2450 });
    expect(parsePaid(" $24.50 ")).toEqual({ ok: true, cents: 2450 });
    expect(parsePaid("$ 1,250.00")).toEqual({ ok: true, cents: 125000 });
    expect(parsePaid("0")).toEqual({ ok: true, cents: 0 });
    expect(parsePaid(19.99)).toEqual({ ok: true, cents: 1999 });
  });

  it("takes empty, null and left out as not noted", () => {
    expect(parsePaid("")).toEqual({ ok: true, cents: null });
    expect(parsePaid("   ")).toEqual({ ok: true, cents: null });
    expect(parsePaid(null)).toEqual({ ok: true, cents: null });
    expect(parsePaid(undefined)).toEqual({ ok: true, cents: null });
  });

  it("refuses what is not a price", () => {
    for (const value of ["-5", "24.555", "abc", "12,5", "1e3", Number.NaN, Number.POSITIVE_INFINITY, -3, true, {}]) {
      expect(parsePaid(value)).toEqual({ ok: false, error: PAID_ERROR });
    }
    expect(parsePaid(String(MAX_PAID_DOLLARS + 1))).toMatchObject({ ok: false });
    expect(parsePaid(String(MAX_PAID_DOLLARS))).toEqual({ ok: true, cents: MAX_PAID_DOLLARS * 100 });
  });
});

describe("money in words", () => {
  it("shows dollars the American way", () => {
    expect(formatDollars(1250)).toBe("$1,250");
    expect(formatCents(2450)).toBe("$24.50");
    expect(formatCents(2400)).toBe("$24");
    expect(rangeText(40, 55)).toBe("$40 to $55");
    expect(rangeText(40, 40)).toBe("$40");
  });

  it("puts an amount back in a field as it would be typed", () => {
    expect(paidFieldText(2450)).toBe("24.50");
    expect(paidFieldText(2400)).toBe("24");
    expect(paidFieldText(null)).toBe("");
  });
});
