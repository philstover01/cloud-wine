// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AiProvider, ResearchResult, WineDetails, WineProfile } from "@/lib/ai";
import { parseResearch } from "@/lib/ai/openai/mapping";
import { RESEARCH_SCHEMA, researchInstructions } from "@/lib/ai/openai/requests";
import { COPIED_RUN, copiedParts, copiesText, hasProfile, profileFrom } from "@/lib/ai/profile";
import { STUB_FIXTURES, createStubProvider } from "@/lib/ai/stub";
import { createWine, getLatestResearch, saveResearchOverride } from "@/lib/db";
import { demoCellar } from "@/lib/demo/cellar";
import { researchAndStore } from "@/lib/research/pipeline";
import { stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
import { researchReport } from "@/lib/research/report";
import { type TempDatabase, openTempDatabase, tickingClock } from "../db/helpers";

const stub = createStubProvider();
const fixture = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!;

const PROFILE: WineProfile = {
  style: "A dry red from the hills, written for this test.",
  taste: "Red fruit and herbs, in words made up for this test.",
  producer: "A made-up family estate.",
  foods: ["Roast chicken", "Pasta"],
};

describe("copiesText", () => {
  const source = "Rocche Alte is a monumental wine of perfumed roses and dark cherries, gripped by powerful tannins.";

  it(`finds ${COPIED_RUN} or more words in a row taken from the source, whatever the case, accents or punctuation`, () => {
    expect(copiesText("A MONUMENTAL wine of perfumed roses, and more.", source)).toBe(true);
    expect(copiesText("Perfumed róses and dark cherries, gripped by tannins", source)).toBe(true);
  });

  it("lets the same subject through in other words", () => {
    expect(copiesText("Rose petal and sour cherry, with firm tannins that soften slowly.", source)).toBe(false);
    expect(copiesText("", source)).toBe(false);
  });

  it("counts a short line found whole in the source as a copy", () => {
    expect(copiesText("gripped by powerful tannins", source)).toBe(true);
    expect(copiesText("roses", source)).toBe(false);
  });

  it("names the parts of a profile that copy a source", () => {
    const copied = { ...PROFILE, taste: "Perfumed roses and dark cherries, gripped by powerful tannins." };
    expect(copiedParts(copied, [source])).toEqual(["taste"]);
    expect(copiedParts(PROFILE, [source])).toEqual([]);
  });
});

describe("stub fixtures: profiles", () => {
  it("give a profile with researched sources, and none when only the label was there to go on", () => {
    for (const { id, research } of STUB_FIXTURES) {
      if (research.rung === 4) expect(research.profile ?? null, id).toBeNull();
      else expect(hasProfile(research.profile), id).toBe(true);
    }
  });

  it("say nothing about a producer the research found nothing on (rung 3)", () => {
    for (const { id, research } of STUB_FIXTURES.filter((f) => f.research.rung === 3)) {
      expect(research.profile?.producer, id).toBeNull();
    }
  });

  it("are well formed: a style and taste line, two or three foods, nothing the app would drop", () => {
    for (const { id, research } of STUB_FIXTURES) {
      if (!research.profile) continue;
      expect(profileFrom(research.profile), id).toEqual(research.profile);
      expect(research.profile.style, id).toBeTruthy();
      expect(research.profile.taste, id).toBeTruthy();
      expect(research.profile.foods.length, id).toBeGreaterThanOrEqual(2);
      expect(research.profile.foods.length, id).toBeLessThanOrEqual(3);
    }
  });

  it("carry sample source text for every wine with sources", () => {
    for (const { id, research, sourceText } of STUB_FIXTURES) {
      if (research.sources.length > 0) expect(sourceText?.length, id).toBeGreaterThan(0);
    }
  });

  it("are never a verbatim copy of the source text they were written from", () => {
    for (const { id, research, sourceText } of STUB_FIXTURES) {
      if (!research.profile) continue;
      expect(copiedParts(research.profile, sourceText ?? []), id).toEqual([]);
      // Nor of the reason given for the window.
      expect(copiedParts(research.profile, [research.reason]), id).toEqual([]);
    }
  });

  it("in the demo cellar are original too, and never copy each other's lines", () => {
    const profiles = demoCellar(new Date(2026, 11, 4))
      .map((sample) => sample.research.profile)
      .filter(hasProfile);
    expect(profiles.length).toBeGreaterThanOrEqual(5);
    for (const profile of profiles) expect(profileFrom(profile)).toEqual(profile);
    const lines = profiles.flatMap((p) => [p.style, p.taste, p.producer]).filter((l): l is string => Boolean(l));
    expect(new Set(lines).size).toBe(lines.length);
  });
});

describe("stub researchWine: profile", () => {
  it("returns the fixture's profile for a known wine, as a copy", async () => {
    const { label, research } = fixture("vennaro-barolo-2016");
    const found = await stub.researchWine(label);
    expect(found.profile).toEqual(research.profile);
    found.profile!.foods.push("Changed");
    expect(research.profile!.foods).not.toContain("Changed");
  });

  it("invents nothing for a wine it does not know", async () => {
    const unknown: WineDetails = { ...fixture("vennaro-barolo-2016").label, producer: "Nobody Known", vintage: 2001 };
    expect((await stub.researchWine(unknown)).profile).toBeNull();
  });
});

describe("OpenAI research request: profile", () => {
  it("asks for a profile, or null, in the strict schema", () => {
    const properties = RESEARCH_SCHEMA.properties as Record<string, { anyOf: Array<Record<string, unknown>> }>;
    expect(RESEARCH_SCHEMA.required).toContain("profile");
    const [shape, empty] = properties.profile.anyOf;
    expect(shape.required).toEqual(["style", "taste", "producer", "foods"]);
    expect(shape.additionalProperties).toBe(false);
    expect(empty).toEqual({ type: "null" });
  });

  it("tells the model to write in its own words, never copy, and never invent", () => {
    const rules = researchInstructions(2026);
    expect(rules).toMatch(/profile:.*own words/);
    expect(rules).toMatch(/Never copy, quote or closely paraphrase a source/);
    expect(rules).toMatch(/null for the whole profile when you found nothing reliable/);
    expect(rules).toMatch(/Never invent tasting notes/);
  });
});

describe("parseResearch: profile", () => {
  const answer = (profile: unknown) =>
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
        profile,
      }),
      citations: [],
    }).profile;

  it("keeps a profile, with its lines tidied", () => {
    expect(answer({ ...PROFILE, style: "  A dry red   from the hills, written for this test. " })).toEqual(PROFILE);
  });

  it("is null when the model found nothing, sent nothing usable, or left it out", () => {
    expect(answer(null)).toBeNull();
    expect(answer({ style: null, taste: "  ", producer: null, foods: [] })).toBeNull();
    expect(answer("A string, not a profile")).toBeNull();
    expect(answer(undefined)).toBeNull();
  });

  it("drops a part that is too long or not text, and keeps the rest", () => {
    expect(answer({ ...PROFILE, taste: "x".repeat(241), producer: 42 })).toEqual({ ...PROFILE, taste: null, producer: null });
  });

  it("keeps at most three different foods", () => {
    const foods = ["Lamb", "lamb", "Beef", "", "Cheese", "Bread"];
    expect(answer({ ...PROFILE, foods })?.foods).toEqual(["Lamb", "Beef", "Cheese"]);
  });
});

describe("storing the profile", () => {
  let temp: TempDatabase;
  beforeEach(() => {
    temp = openTempDatabase();
  });
  afterEach(async () => {
    await whenResearchIdle();
    stopResearchQueue();
    temp.cleanup();
  });

  const result = (profile: WineProfile | null | undefined): ResearchResult => ({
    readyFrom: 2027,
    peak: 2030,
    drinkBy: 2034,
    rung: 2,
    confidence: "medium",
    reason: "A sample reason written for this test.",
    sources: [{ title: "Sample source", url: "https://example.com/cloud-wine-test/sample" }],
    origin: null,
    profile,
  });
  const answering = (...answers: ResearchResult[]): AiProvider => ({
    ...stub,
    researchWine: async () => answers.shift()!,
  });

  it("stores the profile with the research row and shows it in the report", async () => {
    const { label, research } = fixture("trois-merles-gevrey-2019");
    const wine = createWine(temp.db, label);
    const stored = await researchAndStore(temp.db, wine.id, { provider: stub });
    expect(stored?.profile).toEqual(research.profile);
    expect(getLatestResearch(temp.db, wine.id)?.profile).toEqual(research.profile);
    expect(researchReport(temp.db, wine.id).research?.profile).toEqual(research.profile);
  });

  it("stores null when the research found nothing reliable", async () => {
    const wine = createWine(temp.db, { ...fixture("trois-merles-gevrey-2019").label, producer: "Nobody Known" });
    for (const profile of [null, undefined, { style: null, taste: null, producer: null, foods: [] }]) {
      const stored = await researchAndStore(temp.db, wine.id, { provider: answering(result(profile)) });
      expect(stored?.profile).toBeNull();
    }
    expect(researchReport(temp.db, wine.id).research?.profile).toBeNull();
  });

  it("is refreshed by research again, and kept with each earlier row", async () => {
    const wine = createWine(temp.db, fixture("trois-merles-gevrey-2019").label);
    const later = { ...PROFILE, taste: "A second look, in new words for this test." };
    const provider = answering(result(PROFILE), result(later), result(null));
    const clock = tickingClock();

    await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(researchReport(temp.db, wine.id).research?.profile).toEqual(PROFILE);

    await researchAndStore(temp.db, wine.id, { provider, clock });
    const report = researchReport(temp.db, wine.id);
    expect(report.research?.profile).toEqual(later);
    expect(report.history.map((entry) => entry.profile)).toEqual([later, PROFILE]);

    // A later look that finds nothing reliable clears it rather than keeping an old one.
    await researchAndStore(temp.db, wine.id, { provider, clock });
    expect(researchReport(temp.db, wine.id).research?.profile).toBeNull();
  });

  it("is not touched by a person's own dates", async () => {
    const wine = createWine(temp.db, fixture("trois-merles-gevrey-2019").label);
    const clock = tickingClock();
    await researchAndStore(temp.db, wine.id, { provider: answering(result(PROFILE)), clock });
    saveResearchOverride(temp.db, { wineId: wine.id, readyFrom: null, peak: null, drinkBy: 2040 }, clock);
    const report = researchReport(temp.db, wine.id);
    expect(report.window.drinkBy).toBe(2040);
    expect(report.research?.profile).toEqual(PROFILE);
  });
});
