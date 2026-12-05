// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AiProvider, PriceEstimate, ResearchResult } from "@/lib/ai";
import { parseResearch } from "@/lib/ai/openai/mapping";
import { RESEARCH_SCHEMA, researchInstructions } from "@/lib/ai/openai/requests";
import { MAX_BOTTLE_PRICE, calendarDay, priceFrom } from "@/lib/ai/price";
import { STUB_FIXTURES, createStubProvider } from "@/lib/ai/stub";
import { addBottle, createWine, saveResearchOverride } from "@/lib/db";
import { researchAndStore } from "@/lib/research/pipeline";
import { stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
import { researchReport } from "@/lib/research/report";
import { readCellarValue } from "@/lib/value/read";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

const stub = createStubProvider();
const fixture = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!;

// Sample listings made up for this test; nothing is quoted from a real page.
const SHOP = { title: "Sample shop listing", url: "https://example.com/cloud-wine-test/shop" };
const PRICE: PriceEstimate = { low: 40, high: 55, confidence: "medium", sources: [SHOP], asOf: "2026-11-20" };

describe("priceFrom", () => {
  it("keeps a range in order with a real page behind it", () => {
    expect(priceFrom(PRICE)).toEqual(PRICE);
    expect(priceFrom({ ...PRICE, low: 39.6, high: 55.4, confidence: " Medium " })).toEqual(PRICE);
  });

  it("is null without a source, so nothing is guessed", () => {
    expect(priceFrom({ ...PRICE, sources: [] })).toBeNull();
    expect(priceFrom({ ...PRICE, sources: [{ title: "Not a page", url: "javascript:alert(1)" }, { title: "x", url: "not a url" }] })).toBeNull();
    expect(priceFrom({ ...PRICE, sources: undefined })).toBeNull();
  });

  it("is null for a range out of order, a price no bottle has, or no confidence", () => {
    expect(priceFrom({ ...PRICE, low: 60, high: 40 })).toBeNull();
    expect(priceFrom({ ...PRICE, low: 0 })).toBeNull();
    expect(priceFrom({ ...PRICE, low: -5 })).toBeNull();
    expect(priceFrom({ ...PRICE, high: MAX_BOTTLE_PRICE + 1 })).toBeNull();
    expect(priceFrom({ ...PRICE, low: "40" })).toBeNull();
    expect(priceFrom({ ...PRICE, confidence: "certain" })).toBeNull();
    expect(priceFrom(null)).toBeNull();
    expect(priceFrom("about $50")).toBeNull();
  });

  it("keeps each page once, at most five, with its host for a missing title", () => {
    const pages = Array.from({ length: 7 }, (_, i) => ({ title: "", url: `https://shop${i}.example.com/wine` }));
    const kept = priceFrom({ ...PRICE, sources: [pages[0], pages[0], ...pages] });
    expect(kept?.sources).toHaveLength(5);
    expect(kept?.sources[0]).toEqual({ title: "shop0.example.com", url: "https://shop0.example.com/wine" });
  });

  it("keeps the day the prices were seen only when it is a real day", () => {
    expect(calendarDay("2026-11-20")).toBe("2026-11-20");
    expect(calendarDay("2026-02-30")).toBeNull();
    expect(calendarDay("November 20")).toBeNull();
    expect(priceFrom({ ...PRICE, asOf: "last week" })?.asOf).toBeNull();
  });
});

describe("parseResearch: price", () => {
  const answer = (price: unknown) =>
    parseResearch({
      text: JSON.stringify({
        readyFrom: 2026,
        peak: 2030,
        drinkBy: 2034,
        rung: 2,
        confidence: "medium",
        reason: "A reason written for this test.",
        sources: [],
        details: null,
        origin: null,
        profile: null,
        price,
      }),
      citations: [],
    });

  it("maps the price range and its sources", () => {
    expect(answer(PRICE).price).toEqual(PRICE);
  });

  it("keeps price pages out of the window's sources", () => {
    expect(answer(PRICE).sources).toEqual([]);
  });

  it("is null when the model found no price, or sent one that cannot be kept", () => {
    expect(answer(null).price).toBeNull();
    expect(answer(undefined).price).toBeNull();
    expect(answer({ ...PRICE, sources: [] }).price).toBeNull();
  });
});

describe("asking for a price", () => {
  it("asks for a range in US dollars with sources, or null, in the strict schema", () => {
    const price = (RESEARCH_SCHEMA.properties as Record<string, { anyOf: Array<Record<string, unknown>> }>).price;
    expect(price.anyOf[1]).toEqual({ type: "null" });
    expect(price.anyOf[0].required).toEqual(["low", "high", "confidence", "asOf", "sources"]);
    expect((RESEARCH_SCHEMA.required as string[]).includes("price")).toBe(true);
  });

  it("tells the model it is an estimate in US dollars, and never to guess", () => {
    const text = researchInstructions(2026);
    expect(text).toContain("US dollars");
    expect(text).toContain("not an appraisal");
    expect(text).toMatch(/never estimate a price from other wines/);
  });
});

describe("stub fixtures: prices", () => {
  it("are well formed where given, and none comes without sources", () => {
    const priced = STUB_FIXTURES.filter((f) => f.research.price);
    expect(priced.length).toBeGreaterThan(3);
    expect(STUB_FIXTURES.some((f) => !f.research.price)).toBe(true);
    for (const { id, research } of priced) expect(priceFrom(research.price), id).toEqual(research.price);
    for (const { id, research } of STUB_FIXTURES.filter((f) => f.research.rung === 4)) expect(research.price ?? null, id).toBeNull();
  });
});

describe("storing the price", () => {
  let temp: TempDatabase;
  beforeEach(() => {
    temp = openTempDatabase();
  });
  afterEach(async () => {
    await whenResearchIdle();
    stopResearchQueue();
    temp.cleanup();
  });

  const result = (price: PriceEstimate | null | undefined): ResearchResult => ({
    readyFrom: 2027,
    peak: 2030,
    drinkBy: 2034,
    rung: 2,
    confidence: "medium",
    reason: "A sample reason written for this test.",
    sources: [],
    origin: null,
    profile: null,
    price,
  });
  const answering = (...answers: ResearchResult[]): AiProvider => ({ ...stub, researchWine: async () => answers.shift()! });

  it("stores the estimate with the research row and shows it in the report", async () => {
    const { label, research } = fixture("trois-merles-gevrey-2019");
    const wine = createWine(temp.db, label);
    const stored = await researchAndStore(temp.db, wine.id, { provider: stub });
    expect(stored?.price).toEqual(research.price);
    expect(researchReport(temp.db, wine.id).research?.price).toEqual(research.price);
  });

  it("is refreshed by research again, and cleared when the new research finds no price", async () => {
    const wine = createWine(temp.db, { producer: "Sample Estate", name: "Red", vintage: 2020 });
    addBottle(temp.db, { wineId: wine.id });
    const later: PriceEstimate = { ...PRICE, low: 45, high: 60 };
    const provider = answering(result(PRICE), result(later), result(null));
    const clock = tickingClock();

    await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(readCellarValue(temp.db).estimate).toEqual({ low: 40, high: 55 });

    await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(researchReport(temp.db, wine.id).history.map((entry) => entry.price)).toEqual([later, PRICE]);
    expect(readCellarValue(temp.db).estimate).toEqual({ low: 45, high: 60 });

    // No old estimate is kept once the newest research finds no price.
    await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(researchReport(temp.db, wine.id).research?.price).toBeNull();
    expect(readCellarValue(temp.db)).toMatchObject({ bottles: 1, priced: 0, estimate: null });
  });

  it("is not touched by a person's own dates", async () => {
    const wine = createWine(temp.db, { producer: "Sample Estate", name: "Red", vintage: 2020 });
    const clock = tickingClock();
    await researchAndStore(temp.db, wine.id, { provider: answering(result(PRICE)), clock });
    saveResearchOverride(temp.db, { wineId: wine.id, readyFrom: null, peak: null, drinkBy: 2040 }, clock);
    expect(researchReport(temp.db, wine.id).research?.price).toEqual(PRICE);
  });
});
