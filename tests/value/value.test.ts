// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { PriceEstimate } from "@/lib/ai/types";
import { type ValueWine, cellarValue, cellarValueLine } from "@/lib/value/value";

const price = (low: number, high: number): PriceEstimate => ({
  low,
  high,
  confidence: "medium",
  sources: [{ title: "Sample shop", url: "https://example.com/shop" }],
  asOf: null,
});

// Original sample wines; none is a real producer.
const wine = (id: number, over: Partial<ValueWine>): ValueWine => ({
  id,
  producer: `Sample Producer ${id}`,
  name: "Red",
  vintage: 2018,
  status: "ready",
  price: null,
  paid: [null],
  ...over,
});

describe("cellarValue", () => {
  it("adds up the estimate per bottle and leaves unpriced bottles out", () => {
    const value = cellarValue([
      wine(1, { price: price(40, 50), paid: [3000, 3000] }),
      wine(2, { price: null, paid: [null, null, null] }),
      wine(3, { price: price(100, 120), paid: [null] }),
    ]);
    expect(value.bottles).toBe(6);
    expect(value.priced).toBe(3);
    expect(value.estimate).toEqual({ low: 180, high: 220 });
    // Paid where it was noted, and only there.
    expect(value.paid).toEqual({ cents: 6000, bottles: 2 });
  });

  it("says nothing is priced rather than guessing", () => {
    const value = cellarValue([wine(1, { paid: [null, null] })]);
    expect(value.estimate).toBeNull();
    expect(value.paid).toBeNull();
    expect(value.mostValuable).toEqual([]);
    expect(value.pastBest).toBeNull();
    expect(cellarValueLine(value)).toBe("Cellar value: no prices found yet");
  });

  it("lists the most valuable bottles, the dearest bottle first", () => {
    const value = cellarValue([
      wine(1, { price: price(20, 30), paid: [null, null, null, null] }),
      wine(2, { price: price(90, 110), paid: [null] }),
      wine(3, { price: price(50, 70), paid: [null] }),
      wine(4, { price: null, paid: [null] }),
    ]);
    expect(value.mostValuable.map((w) => [w.id, w.bottles, w.total])).toEqual([
      [2, 1, { low: 90, high: 110 }],
      [3, 1, { low: 50, high: 70 }],
      [1, 4, { low: 80, high: 120 }],
    ]);
  });

  it("keeps at most five in the most valuable list", () => {
    const value = cellarValue(Array.from({ length: 8 }, (_, i) => wine(i + 1, { price: price(10 + i, 20 + i) })));
    expect(value.mostValuable).toHaveLength(5);
    expect(value.mostValuable[0].id).toBe(8);
  });

  it("gives the value by status, most urgent first, and picks out what is past its best", () => {
    const value = cellarValue([
      wine(1, { status: "hold", price: price(30, 40), paid: [null] }),
      wine(2, { status: "past", price: price(80, 100), paid: [null, null] }),
      wine(3, { status: "drink_up", price: null, paid: [null] }),
      wine(4, { status: "drink_up", price: price(20, 25), paid: [null] }),
      wine(5, { status: null, price: null, paid: [null] }),
    ]);
    expect(value.byStatus).toEqual([
      { status: "past", bottles: 2, priced: 2, estimate: { low: 160, high: 200 } },
      { status: "drink_up", bottles: 2, priced: 1, estimate: { low: 20, high: 25 } },
      { status: "hold", bottles: 1, priced: 1, estimate: { low: 30, high: 40 } },
      { status: null, bottles: 1, priced: 0, estimate: null },
    ]);
    expect(value.pastBest).toEqual({ bottles: 3, estimate: { low: 180, high: 225 } });
  });

  it("skips wines with no bottles in the cellar", () => {
    const value = cellarValue([wine(1, { price: price(40, 50), paid: [] })]);
    expect(value.bottles).toBe(0);
    expect(cellarValueLine(value)).toBeNull();
  });
});

describe("cellarValueLine", () => {
  it("calls the total an estimate and says how many bottles have no price", () => {
    expect(cellarValueLine(cellarValue([wine(1, { price: price(1200, 1500), paid: [null, null] })]))).toBe(
      "Cellar value: an estimated $2,400 to $3,000",
    );
    expect(
      cellarValueLine(cellarValue([wine(1, { price: price(40, 50) }), wine(2, { paid: [null, null] })])),
    ).toBe("Cellar value: an estimated $40 to $50 (2 bottles with no price)");
  });
});
