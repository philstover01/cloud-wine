import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { CellarValue } from "@/components/CellarValue";
import { WineValue, paidSummary } from "@/components/WineValue";
import type { PriceEstimate } from "@/lib/ai/types";
import { cellarValue } from "@/lib/value/value";

// Sample listings made up for this test.
const PRICE: PriceEstimate = {
  low: 85,
  high: 120,
  confidence: "high",
  sources: [{ title: "Sample shop listing", url: "https://example.com/cloud-wine-test/shop" }],
  asOf: "2026-11-20",
};
const bottles = [
  { id: 1, addedDay: "November 1, 2026", paidCents: null },
  { id: 2, addedDay: "November 2, 2026", paidCents: null },
];

afterEach(() => {
  vi.unstubAllGlobals();
  router.refresh.mockReset();
});

describe("What it is worth, on the wine page", () => {
  it("shows the estimate per bottle with its confidence and sources, and says it is not an appraisal", () => {
    render(<WineValue wineId={7} price={PRICE} researched pricedDay="November 20, 2026" bottles={bottles} />);
    const card = screen.getByTestId("wine-value");
    expect(within(card).getByText("Estimate: $85 to $120 a bottle")).toBeInTheDocument();
    expect(within(card).getByText("About $170 to $240 for the 2 in the cellar.")).toBeInTheDocument();
    expect(card).toHaveTextContent("Confidence: High");
    expect(card).toHaveTextContent("An estimate of what shops ask for it now, from prices seen November 20, 2026. Not an appraisal.");
    expect(within(card).getByRole("link", { name: "Sample shop listing" })).toHaveAttribute("href", PRICE.sources[0].url);
  });

  it('says "No price found" when the research found none, never a guess', () => {
    render(<WineValue wineId={7} price={null} researched pricedDay="" bottles={bottles} />);
    expect(screen.getByTestId("price-estimate")).toHaveTextContent(/^No price found\./);
    expect(screen.getByTestId("wine-value")).not.toHaveTextContent("$");
  });

  it("waits for the research before saying anything about price", () => {
    render(<WineValue wineId={7} price={null} researched={false} pricedDay="" bottles={[]} />);
    expect(screen.getByTestId("price-estimate")).toHaveTextContent("No price yet. An estimate comes with the research.");
    expect(screen.queryByText("What you paid")).toBeNull();
  });

  it("notes what was paid for every bottle in the cellar, or for one", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ bottles: [] }), { status: 200 });
      }),
    );
    render(<WineValue wineId={7} price={PRICE} researched pricedDay="" bottles={bottles} />);
    expect(screen.getByTestId("paid-summary")).toHaveTextContent("Not noted yet.");

    fireEvent.click(screen.getByRole("button", { name: "Note what you paid" }));
    fireEvent.change(screen.getByLabelText("What one bottle cost"), { target: { value: "$24.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(calls).toEqual([{ url: "/api/wines/7/paid", body: { paid: 24.5 } }]);

    fireEvent.click(screen.getByRole("button", { name: "Note what you paid" }));
    fireEvent.change(screen.getByLabelText("For"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("What one bottle cost"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].body).toEqual({ paid: null, bottleId: 2 });
  });

  it("says what is wrong with an amount before sending it", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<WineValue wineId={7} price={null} researched pricedDay="" bottles={bottles.slice(0, 1)} />);
    fireEvent.click(screen.getByRole("button", { name: "Note what you paid" }));
    fireEvent.change(screen.getByLabelText("What one bottle cost"), { target: { value: "lots" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Type what one bottle cost, like 24 or 24.50.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sums up what was paid in plain words", () => {
    expect(paidSummary([{ id: 1, addedDay: "", paidCents: 2400 }])).toBe("$24 for this bottle.");
    expect(paidSummary(bottles.map((b) => ({ ...b, paidCents: 2400 })))).toBe("$24 a bottle.");
    expect(paidSummary([{ ...bottles[0], paidCents: 2000 }, { ...bottles[1], paidCents: 3000 }])).toBe("$50 for the 2 bottles.");
    expect(paidSummary([{ ...bottles[0], paidCents: 2000 }, bottles[1]])).toBe("Noted for 1 of 2 bottles, $20 in all.");
  });
});

describe("the Cellar value screen", () => {
  const price = (low: number, high: number): PriceEstimate => ({ ...PRICE, low, high });
  // Original sample wines; none is a real producer.
  const value = cellarValue([
    { id: 1, producer: "Sample Estate", name: "Old Red", vintage: 2005, status: "past", price: price(90, 110), paid: [6000, null] },
    { id: 2, producer: "Sample Farm", name: "White", vintage: 2022, status: "ready", price: price(20, 25), paid: [null] },
    { id: 3, producer: "Sample Hill", name: "Rosé", vintage: 2024, status: "hold", price: null, paid: [null] },
  ]);

  it("shows the estimated total, what was paid, and calls it an estimate", () => {
    render(<CellarValue value={value} />);
    const total = screen.getByTestId("value-total");
    expect(within(total).getByText("$200 to $245")).toBeInTheDocument();
    expect(total).toHaveTextContent("For 3 of the 4 bottles in the cellar. 1 bottle with no price found is left out.");
    expect(total).toHaveTextContent(/estimates? from the research/i);
    expect(total).toHaveTextContent("not an appraisal");
    expect(screen.getByTestId("value-paid")).toHaveTextContent("$60 for the 1 bottle where it was noted.");
  });

  it("makes the bottles worth the most and past their best stand out", () => {
    render(<CellarValue value={value} />);
    expect(screen.getByTestId("value-past-best")).toHaveTextContent("2 bottles worth about $180 to $220 are at Drink up or Past.");
    const list = screen.getByRole("heading", { name: "The most valuable bottles" }).parentElement!;
    const links = within(list).getAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/wines/1#value");
    expect(links[0]).toHaveTextContent("Past");
    expect(within(screen.getByTestId("value-by-status")).getAllByRole("listitem")[0]).toHaveTextContent("Past2 bottles · about $180 to $220");
  });

  it("says plainly when nothing has a price yet", () => {
    render(<CellarValue value={cellarValue([{ id: 3, producer: "Sample Hill", name: "Rosé", vintage: 2024, status: null, price: null, paid: [null] }])} />);
    expect(screen.getByText("No prices found yet.")).toBeInTheDocument();
    expect(screen.queryByTestId("value-past-best")).toBeNull();
  });
});
