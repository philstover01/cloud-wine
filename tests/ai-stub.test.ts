// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isWholeArea } from "@/lib/origins/lookup";
import {
  CONFIDENCE_LEVELS,
  ORIGIN_BASES,
  RUNGS,
  WINE_COLOURS,
  type CellarBottle,
  type DrinkStatus,
  type WineDetails,
} from "@/lib/ai";
import { STUB_FIXTURES, STUB_REFERENCE_YEAR, createStubProvider, stubLabelImage } from "@/lib/ai/stub";

const stub = createStubProvider();

function fixture(id: string) {
  const found = STUB_FIXTURES.find((f) => f.id === id);
  if (!found) throw new Error(`missing fixture ${id}`);
  return found;
}

function bottle(bottleId: number, fixtureId: string, status: DrinkStatus | null): CellarBottle {
  return { bottleId, wine: fixture(fixtureId).label, status };
}

describe("stub fixtures", () => {
  it("has at least 12 distinct wines", () => {
    expect(STUB_FIXTURES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(STUB_FIXTURES.map((f) => f.id)).size).toBe(STUB_FIXTURES.length);
    const wines = STUB_FIXTURES.map((f) => `${f.label.producer}|${f.label.name}|${f.label.vintage}`);
    expect(new Set(wines).size).toBe(STUB_FIXTURES.length);
  });

  it("covers all four rungs, with at least two wines on each", () => {
    for (const rung of RUNGS) {
      expect(STUB_FIXTURES.filter((f) => f.research.rung === rung).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("is varied: several countries, every colour but orange, a sparkling and a non-vintage wine", () => {
    expect(new Set(STUB_FIXTURES.map((f) => f.label.country)).size).toBeGreaterThanOrEqual(6);
    const colours = new Set(STUB_FIXTURES.map((f) => f.label.colour));
    expect(colours).toContain("red");
    expect(colours).toContain("white");
    expect(colours).toContain("rose");
    expect(STUB_FIXTURES.some((f) => f.label.style === "sparkling")).toBe(true);
    expect(STUB_FIXTURES.some((f) => f.label.vintage === null)).toBe(true);
  });

  it("follows the confidence ladder", () => {
    for (const { id, research } of STUB_FIXTURES) {
      const allowed = { 1: ["high"], 2: ["medium"], 3: ["low", "medium"], 4: ["low"] }[research.rung];
      expect(allowed, id).toContain(research.confidence);
    }
  });

  it("has well-formed results", () => {
    for (const { id, label, research } of STUB_FIXTURES) {
      expect(label.producer, id).not.toBe("");
      expect(label.name, id).not.toBe("");
      if (label.colour !== null) expect(WINE_COLOURS, id).toContain(label.colour);
      expect(CONFIDENCE_LEVELS, id).toContain(research.confidence);
      expect(research.reason.length, id).toBeGreaterThan(10);
      expect(research.reason, id).not.toContain("\n");
      expect(research.readyFrom!, id).toBeLessThanOrEqual(research.peak!);
      expect(research.peak!, id).toBeLessThanOrEqual(research.drinkBy!);
      if (label.vintage !== null) expect(research.readyFrom!, id).toBeGreaterThanOrEqual(label.vintage);
      // Rungs 1 to 3 rest on something that can be linked to.
      if (research.rung < 4) expect(research.sources.length, id).toBeGreaterThan(0);
      for (const s of research.sources) {
        expect(s.title, id).not.toBe("");
        // Sample links only: never a real publication.
        expect(new URL(s.url).hostname, id).toBe("example.com");
      }
      if (research.origin) {
        expect(Math.abs(research.origin.lat), id).toBeLessThanOrEqual(90);
        expect(Math.abs(research.origin.lng), id).toBeLessThanOrEqual(180);
      }
    }
  });

  it("lists only pages about the wine as sources, never one used to find a place", () => {
    for (const { id, research } of STUB_FIXTURES) {
      for (const s of research.sources) {
        expect(`${s.title} ${s.url}`, id).not.toMatch(/\b(coordinates|latitude|longitude|map)\b/i);
      }
    }
  });

  it("gives a point only with what it is the location of, and never the middle of a state or country", () => {
    for (const { id, label, research } of STUB_FIXTURES) {
      if (!research.origin) continue;
      expect(ORIGIN_BASES, id).toContain(research.origin.basis);
      expect(isWholeArea(label), id).toBe(false);
    }
  });
});

describe("stub readLabel", () => {
  it("reads a marked image as its fixture", async () => {
    for (const f of STUB_FIXTURES) {
      expect(await stub.readLabel(stubLabelImage(f.id))).toEqual(f.label);
    }
  });

  it("reads any other image as one of the fixtures, the same one every time", async () => {
    const photo = { data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]), mediaType: "image/jpeg" };
    const first = await stub.readLabel(photo);
    const second = await createStubProvider().readLabel({ ...photo, data: Uint8Array.from(photo.data) });
    expect(second).toEqual(first);
    expect(STUB_FIXTURES.map((f) => f.label)).toContainEqual(first);
  });

  it("spreads different images across the fixtures", async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const read = await stub.readLabel({ data: new Uint8Array([i, i * 7, 42, 255 - i]), mediaType: "image/png" });
      seen.add(`${read.producer}|${read.name}`);
    }
    expect(seen.size).toBeGreaterThan(STUB_FIXTURES.length / 2);
  });

  it("returns a copy, so callers cannot change the fixtures", async () => {
    const read = await stub.readLabel(stubLabelImage("vennaro-barolo-2016"));
    read.producer = "Changed";
    read.grapes.push("Changed");
    expect(await stub.readLabel(stubLabelImage("vennaro-barolo-2016"))).toEqual(fixture("vennaro-barolo-2016").label);
  });

  it("rejects an empty image and an unknown fixture id", async () => {
    await expect(stub.readLabel({ data: new Uint8Array(), mediaType: "image/jpeg" })).rejects.toThrow(/empty/);
    expect(() => stubLabelImage("no-such-wine")).toThrow(/No stub fixture/);
  });
});

/** What research on a wine the stub knows says about the wine itself. */
function placeAndGrapes(f: (typeof STUB_FIXTURES)[number]) {
  const { appellation, region, subRegion, country, vineyard, grapes } = f.label;
  return {
    appellation,
    region,
    ...(subRegion ? { subRegion } : {}),
    country,
    ...(vineyard ? { vineyard } : {}),
    grapes,
  };
}

describe("stub researchWine", () => {
  it("returns the fixture research for a known wine", async () => {
    for (const f of STUB_FIXTURES) {
      expect(await stub.researchWine(f.label)).toEqual({ ...f.research, details: placeAndGrapes(f) });
    }
  });

  it("matches a known wine whatever the case, accents or punctuation", async () => {
    const typed: WineDetails = {
      ...fixture("penalara-rioja-2017").label,
      producer: "  bodegas PENALARA ",
      name: "reserva",
      appellation: null,
    };
    const known = fixture("penalara-rioja-2017");
    // The place and grapes are the wine's own, not what was typed: the appellation left out comes back.
    expect(await stub.researchWine(typed)).toEqual({ ...known.research, details: placeAndGrapes(known) });
  });

  it("treats another vintage of a known wine as unknown", async () => {
    const other = { ...fixture("vennaro-barolo-2016").label, vintage: 2012 };
    const result = await stub.researchWine(other);
    expect(result.rung).toBe(4);
    expect(result.readyFrom).toBe(2014);
  });

  it("falls back to a rung 4 style rule for an unknown wine", async () => {
    const unknown: WineDetails = {
      producer: "Nobody Vineyards",
      name: "House Red",
      vintage: 2020,
      appellation: null,
      region: null,
      country: null,
      grapes: [],
      colour: "red",
      style: null,
    };
    expect(await stub.researchWine(unknown)).toEqual({
      readyFrom: 2022,
      peak: 2024,
      drinkBy: 2028,
      rung: 4,
      confidence: "low",
      reason: "Only the label to go on; a broad rule for a red.",
      sources: [],
      price: null,
      origin: null,
      profile: null,
    });

    const white = await stub.researchWine({ ...unknown, colour: "white" });
    expect([white.readyFrom, white.peak, white.drinkBy]).toEqual([2021, 2022, 2024]);
    const rose = await stub.researchWine({ ...unknown, colour: "rose" });
    expect(rose.drinkBy).toBe(2022);
    const port = await stub.researchWine({ ...unknown, style: "Fortified" });
    expect(port.drinkBy).toBe(2045);
    const fizz = await stub.researchWine({ ...unknown, colour: "white", style: "sparkling" });
    expect(fizz.drinkBy).toBe(2023);
    const mystery = await stub.researchWine({ ...unknown, colour: null });
    expect(mystery.reason).toContain("unknown style");
  });

  it("counts an unknown non-vintage wine from the reference year, not the clock", async () => {
    const nv: WineDetails = {
      producer: "Nobody Vineyards",
      name: "Brut",
      vintage: null,
      appellation: null,
      region: null,
      country: null,
      grapes: [],
      colour: "white",
      style: "sparkling",
    };
    expect((await stub.researchWine(nv)).readyFrom).toBe(STUB_REFERENCE_YEAR);
    expect((await createStubProvider({ referenceYear: 2030 }).researchWine(nv)).drinkBy).toBe(2033);
  });

  it("returns a copy, so callers cannot change the fixtures", async () => {
    const wine = fixture("vennaro-barolo-2016").label;
    const result = await stub.researchWine(wine);
    result.sources.pop();
    result.origin!.lat = 0;
    result.details!.grapes.push("Changed");
    const known = fixture("vennaro-barolo-2016");
    expect(await stub.researchWine(wine)).toEqual({ ...known.research, details: placeAndGrapes(known) });
    expect(known.label.grapes).not.toContain("Changed");
  });
});

describe("stub recommend", () => {
  const cellar: CellarBottle[] = [
    bottle(1, "bellerive-saint-julien-2020", "hold"),
    bottle(2, "vennaro-barolo-2016", "ready"),
    bottle(3, "halloran-cabernet-2018", "peak"),
    bottle(4, "halloran-cabernet-2018", "peak"),
    bottle(5, "coste-blanche-sancerre-2023", "drink_up"),
    bottle(6, "aubrac-tessier-champagne-nv", "ready"),
    bottle(7, "casa-lumera-rose-2024", "past"),
    bottle(8, "kestrel-flat-shiraz-2019", null),
  ];

  it("prefers Peak and Drink up, and gives each pick a reason", async () => {
    const { picks } = await stub.recommend(cellar, { description: "Tuesday supper" });
    expect(picks).toEqual([
      { bottleId: 3, reason: "At its peak." },
      { bottleId: 5, reason: "Should be opened soon." },
      { bottleId: 2, reason: "Ready to drink." },
    ]);
  });

  it("only ever returns bottles that were passed in, one per wine", async () => {
    const { picks } = await stub.recommend(cellar, { description: "Big party", guests: 12, maxPicks: 50 });
    const ids = picks.map((p) => p.bottleId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(cellar.map((b) => b.bottleId)).toContain(id);
    expect(ids).not.toContain(4); // the second bottle of the same Cabernet
    expect(ids).toHaveLength(6);
  });

  it("leaves Hold bottles alone unless asked", async () => {
    const usual = await stub.recommend(cellar, { description: "Dinner", maxPicks: 50 });
    expect(usual.picks.map((p) => p.bottleId)).not.toContain(1);

    const asked = await stub.recommend(cellar, { description: "Happy to open something young", maxPicks: 50 });
    const hold = asked.picks.find((p) => p.bottleId === 1);
    expect(hold?.reason).toBe("Still young, but you asked.");
    expect(asked.picks.at(-1)?.bottleId).toBe(1);
  });

  it("leans towards wines that suit the menu", async () => {
    const fish = await stub.recommend(cellar, { description: "Dinner for four", menu: "Grilled fish", maxPicks: 1 });
    expect(fish.picks).toEqual([{ bottleId: 5, reason: "Should be opened soon, and a white suits the food." }]);

    const lamb = await stub.recommend(cellar, { description: "Sunday lunch", menu: "Roast lamb", maxPicks: 2 });
    expect(lamb.picks.map((p) => p.bottleId)).toEqual([3, 2]);

    const toast = await stub.recommend(cellar, { description: "Anniversary toast", maxPicks: 3 });
    expect(toast.picks.map((p) => p.bottleId)).toContain(6);
    expect(toast.picks.find((p) => p.bottleId === 6)?.reason).toBe("Ready to drink, and bubbles suit the occasion.");
  });

  it("handles an unresearched bottle, an empty cellar and a zero limit", async () => {
    const only = await stub.recommend([bottle(8, "kestrel-flat-shiraz-2019", null)], { description: "Anything" });
    expect(only.picks).toEqual([{ bottleId: 8, reason: "Not researched yet." }]);
    expect(await stub.recommend([], { description: "Dinner" })).toEqual({ picks: [] });
    expect(await stub.recommend(cellar, { description: "Dinner", maxPicks: 0 })).toEqual({ picks: [] });
  });

  it("is deterministic and does not reorder the cellar it was given", async () => {
    const before = cellar.map((b) => b.bottleId);
    const a = await stub.recommend(cellar, { description: "Steak night", guests: 4 });
    const b = await createStubProvider().recommend([...cellar].reverse(), { description: "Steak night", guests: 4 });
    expect(b).toEqual(a);
    expect(cellar.map((x) => x.bottleId)).toEqual(before);
  });
});
