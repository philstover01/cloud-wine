// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AiProvider, ResearchDetails, ResearchResult, WineDetails } from "@/lib/ai";
import { STUB_FIXTURES, createStubProvider } from "@/lib/ai/stub";
import { parseResearch } from "@/lib/ai/openai/mapping";
import { RESEARCH_SCHEMA, researchInstructions } from "@/lib/ai/openai/requests";
import { editWine } from "@/lib/cellar/manual";
import { type Wine, createWine, getWine, listResearch } from "@/lib/db";
import { lookupOrigin } from "@/lib/origins/lookup";
import { fillFromResearch } from "@/lib/research/fill";
import { researchAndStore, wineDetails } from "@/lib/research/pipeline";
import { detailsToFill, fromResearchLine, stillFromResearch } from "@/lib/wines/from-research";
import { winePage } from "@/lib/wines/page";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
beforeEach(() => {
  temp = openTempDatabase();
});
afterEach(() => temp.cleanup());

// Original sample wines; not real producers.
/** A front label that names the producer, the wine and the year, and nothing else. */
const bareLabel: WineDetails = {
  producer: "Cantina Tre Gufi",
  name: "Costa Serena",
  vintage: 2019,
  appellation: null,
  region: null,
  country: null,
  grapes: [],
  colour: "red",
  style: "still",
};
const barolo: ResearchDetails = { appellation: "Barolo", region: "Piedmont", country: "Italy", grapes: ["Nebbiolo"] };
/** A place the bundled table does not have. */
const invented: ResearchDetails = { appellation: "Vale Inventado", region: "Serra Inventada", country: "Portugal", grapes: [] };

const stub = createStubProvider();
/** A provider whose research finds these details (and this point, if any). */
function providerFinding(details: ResearchResult["details"], origin: ResearchResult["origin"] = null): AiProvider {
  return { ...stub, researchWine: async (wine) => ({ ...(await stub.researchWine(wine)), details, origin }) };
}

const now = (wineId: number): Wine => getWine(temp.db, wineId)!;
const point = (wineId: number) => ({ lat: now(wineId).lat, lng: now(wineId).lng });
const tablePoint = (place: Parameters<typeof lookupOrigin>[0]) => {
  const found = lookupOrigin(place)!;
  return { lat: found.lat, lng: found.lng };
};

describe("research fills in what the label does not say", () => {
  it("fills the appellation, region, country and grapes of a wine that has none, and marks them", async () => {
    const wine = createWine(temp.db, bareLabel);
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo) });

    expect(now(wine.id)).toMatchObject({ ...barolo, fromResearch: ["appellation", "region", "country", "grapes"] });
    // The research itself is stored as before.
    expect(listResearch(temp.db, wine.id)).toHaveLength(1);
  });

  it("leaves what identifies the wine, its colour and its style alone", async () => {
    const wine = createWine(temp.db, bareLabel);
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo) });
    const { producer, name, vintage, colour, style } = bareLabel;
    expect(now(wine.id)).toMatchObject({ producer, name, vintage, colour, style });
  });

  it("keeps every detail a person typed, and fills only the gaps", async () => {
    const wine = createWine(temp.db, { ...bareLabel, region: "Langhe", grapes: ["Nebbiolo", "Barbera"] });
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo) });

    expect(now(wine.id)).toMatchObject({
      appellation: "Barolo",
      region: "Langhe",
      country: "Italy",
      grapes: ["Nebbiolo", "Barbera"],
      fromResearch: ["appellation", "country"],
    });
  });

  it("changes nothing on a wine whose details are all there", async () => {
    const typed = { ...bareLabel, appellation: "Barbaresco", region: "Langhe", country: "Italia", grapes: ["Nebbiolo"] };
    const wine = createWine(temp.db, typed);
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo) });
    expect(wineDetails(now(wine.id))).toEqual(typed);
    expect(now(wine.id).fromResearch).toEqual([]);
  });

  it("does not change a detail an earlier research filled in", async () => {
    const wine = createWine(temp.db, bareLabel);
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo) });
    await researchAndStore(temp.db, wine.id, {
      provider: providerFinding({ appellation: "Barbaresco", region: "Langhe", country: "Italia", grapes: ["Dolcetto"] }),
    });
    expect(now(wine.id)).toMatchObject({ ...barolo, fromResearch: ["appellation", "region", "country", "grapes"] });
  });

  it("fills nothing when the research found nothing, or says nothing about details", async () => {
    const wine = createWine(temp.db, bareLabel);
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(null) });
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(undefined) });
    await researchAndStore(temp.db, wine.id, {
      provider: providerFinding({ appellation: "  ", region: null, country: "", grapes: [" "] }),
    });
    expect(wineDetails(now(wine.id))).toEqual(bareLabel);
    expect(now(wine.id).fromResearch).toEqual([]);
  });

  it("fills a wine the stub knows when it was typed in with only its name and year", async () => {
    const { label } = STUB_FIXTURES.find((f) => f.id === "vennaro-barolo-2016")!;
    const wine = createWine(temp.db, { ...label, appellation: null, region: null, country: null, grapes: [] });
    await researchAndStore(temp.db, wine.id, { provider: stub });
    expect(wineDetails(now(wine.id))).toEqual(label);
  });

  it("answers undefined for a wine that is not on the list", () => {
    expect(fillFromResearch(temp.db, 999, { origin: null, details: barolo })).toBeUndefined();
  });
});

describe("the point on the map when research fills in a place", () => {
  it("gives a wine with no place and no point the table's point for the place found", async () => {
    const wine = createWine(temp.db, bareLabel);
    expect(point(wine.id)).toEqual({ lat: null, lng: null });

    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo, { lat: 10, lng: 10, basis: "producer" }) });
    expect(point(wine.id)).toEqual(tablePoint(barolo));
  });

  it("moves the point when the fuller place is one the table has", async () => {
    // Typed in as "Santa Barbara County" only, so it sits on the table's point for the county.
    const county = tablePoint({ appellation: null, region: "Santa Barbara County", country: null });
    const wine = createWine(temp.db, { ...bareLabel, region: "Santa Barbara County", ...county });

    await researchAndStore(temp.db, wine.id, {
      provider: providerFinding({ appellation: "Sta. Rita Hills", region: "Central Coast", country: "United States", grapes: [] }),
    });
    expect(now(wine.id)).toMatchObject({ appellation: "Sta. Rita Hills", region: "Santa Barbara County", country: "United States" });
    expect(point(wine.id)).toEqual(tablePoint({ appellation: "Sta. Rita Hills", country: "United States" }));
    expect(point(wine.id)).not.toEqual(county);
  });

  it.each([
    { region: "California", appellation: null },
    { region: null, appellation: "California" },
    { region: null, appellation: "Vin de France" },
  ])("never gives a wine labeled with a whole state or country a narrower place: %o", async (place) => {
    const wine = createWine(temp.db, { ...bareLabel, ...place, country: null });
    await researchAndStore(temp.db, wine.id, {
      provider: providerFinding({
        appellation: "Sta. Rita Hills",
        region: "Central Coast",
        subRegion: "Santa Ynez Valley",
        vineyard: "Some Vineyard",
        country: "United States",
        grapes: ["Pinot Noir"],
      }),
    });
    expect(now(wine.id)).toMatchObject({ ...place, subRegion: null, vineyard: null, country: "United States", grapes: ["Pinot Noir"] });
    expect(now(wine.id).fromResearch).toEqual(["country", "grapes"]);
  });

  it("fills the sub-region and the vineyard when the label left them out", async () => {
    const wine = createWine(temp.db, { ...bareLabel, appellation: "Barolo", country: "Italy" });
    await researchAndStore(temp.db, wine.id, {
      provider: providerFinding({ ...barolo, subRegion: "Langhe", vineyard: "Cannubi" }),
    });
    expect(now(wine.id)).toMatchObject({ appellation: "Barolo", subRegion: "Langhe", vineyard: "Cannubi" });
    expect(now(wine.id).fromResearch).toEqual(["vineyard", "subRegion", "region", "grapes"]);
  });

  it("takes the research's point when the table does not have the place and the wine has no point", async () => {
    const wine = createWine(temp.db, bareLabel);
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(invented, { lat: 41.1, lng: -7.3, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });

  it("keeps a point the wine already has when the table does not have the place", async () => {
    const wine = createWine(temp.db, { ...bareLabel, lat: 41.1, lng: -7.3 });
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(invented, { lat: 10, lng: 10, basis: "appellation" }) });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });

  it("does not take the middle of a country when a country is all that was found", async () => {
    const wine = createWine(temp.db, bareLabel);
    const found = { appellation: null, region: null, country: "Ruritania", grapes: [] };
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(found, { lat: 10, lng: 10, basis: "appellation" }) });
    expect(now(wine.id).country).toBe("Ruritania");
    expect(point(wine.id)).toEqual({ lat: null, lng: null });
  });

  it("leaves the point alone when only the grapes are filled in", async () => {
    const wine = createWine(temp.db, { ...bareLabel, ...invented, lat: 41.1, lng: -7.3 });
    await researchAndStore(temp.db, wine.id, { provider: providerFinding({ ...barolo, grapes: ["Touriga Nacional"] }) });
    expect(now(wine.id)).toMatchObject({ ...invented, grapes: ["Touriga Nacional"], fromResearch: ["grapes"] });
    expect(point(wine.id)).toEqual({ lat: 41.1, lng: -7.3 });
  });
});

describe("the mark once a person edits the wine", () => {
  async function filled(): Promise<Wine> {
    const wine = createWine(temp.db, bareLabel);
    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo) });
    return now(wine.id);
  }

  it("is on the wine page", async () => {
    const wine = await filled();
    expect(winePage(temp.db, wine.id)!.fromResearch).toEqual(["appellation", "region", "country", "grapes"]);
  });

  it("stays on details the person left as they were, and goes from ones they changed", async () => {
    const wine = await filled();
    editWine(temp.db, wine.id, { wine: { ...wineDetails(wine), region: "Langhe", grapes: ["Nebbiolo", "Barbera"] } });
    expect(now(wine.id)).toMatchObject({ region: "Langhe", fromResearch: ["appellation", "country"] });
  });

  it("goes from a detail the person emptied, and research may fill that one again", async () => {
    const wine = await filled();
    editWine(temp.db, wine.id, { wine: { ...wineDetails(wine), country: null } });
    expect(now(wine.id).fromResearch).toEqual(["appellation", "region", "grapes"]);

    await researchAndStore(temp.db, wine.id, { provider: providerFinding(barolo) });
    expect(now(wine.id)).toMatchObject({ country: "Italy", fromResearch: ["appellation", "region", "country", "grapes"] });
  });

  it("is untouched when only the number of bottles changes", async () => {
    const wine = await filled();
    editWine(temp.db, wine.id, { bottlesInCellar: 2 });
    expect(now(wine.id).fromResearch).toEqual(["appellation", "region", "country", "grapes"]);
  });

  it("is never given to a detail research did not fill, whatever the person changes it back to", async () => {
    const wine = createWine(temp.db, { ...bareLabel, ...barolo });
    editWine(temp.db, wine.id, { wine: { ...bareLabel, ...barolo } });
    expect(now(wine.id).fromResearch).toEqual([]);
  });
});

describe("the helpers", () => {
  it("detailsToFill gives only what is missing and was found", () => {
    expect(detailsToFill({ appellation: null, region: " ", country: "Italy", grapes: [] }, barolo)).toEqual({
      appellation: "Barolo",
      region: "Piedmont",
      grapes: ["Nebbiolo"],
    });
    expect(detailsToFill(barolo, barolo)).toEqual({});
    expect(detailsToFill({ appellation: null, region: null, country: null, grapes: [] }, null)).toEqual({});
  });

  it("stillFromResearch keeps a mark only on an unchanged detail", () => {
    const after = { ...barolo, country: "Italia" };
    expect(stillFromResearch(["region", "country"], barolo, after)).toEqual(["region"]);
    expect(stillFromResearch([], barolo, barolo)).toEqual([]);
  });

  it("fromResearchLine says it in plain words", () => {
    expect(fromResearchLine([])).toBe("");
    expect(fromResearchLine(["country"])).toBe("The country is from research, not the label.");
    expect(fromResearchLine(["grapes"])).toBe("The grapes are from research, not the label.");
    expect(fromResearchLine(["grapes", "appellation"])).toBe("The appellation and grapes are from research, not the label.");
    expect(fromResearchLine(["appellation", "region", "country", "grapes"])).toBe(
      "The appellation, region, country and grapes are from research, not the label.",
    );
  });
});

describe("what the model is asked for and what is taken from it", () => {
  const answer = (details: unknown) =>
    parseResearch({
      text: JSON.stringify({
        readyFrom: 2027,
        peak: 2030,
        drinkBy: 2034,
        rung: 4,
        confidence: "low",
        reason: "A sample reason written for this test.",
        sources: [],
        origin: null,
        details,
      }),
      citations: [],
    }).details;

  it("asks for the details in the schema and the instructions", () => {
    const schema = RESEARCH_SCHEMA as { properties: Record<string, { properties?: object }>; required: string[] };
    expect(schema.required).toContain("details");
    expect(Object.keys(schema.properties.details.properties!)).toEqual([
      "appellation",
      "region",
      "subRegion",
      "country",
      "vineyard",
      "grapes",
    ]);
    expect(researchInstructions(2026)).toContain("- details:");
  });

  it("tidies what comes back", () => {
    expect(answer({ appellation: " Barolo  DOCG ", region: "", country: "Italy", grapes: ["Nebbiolo", "nebbiolo", " ", 7] })).toEqual({
      appellation: "Barolo DOCG",
      region: null,
      country: "Italy",
      grapes: ["Nebbiolo"],
    });
  });

  it("takes nothing from an answer with no details, or with details that are not text", () => {
    expect(answer(undefined)).toBeNull();
    expect(answer("Barolo")).toBeNull();
    expect(answer({ appellation: null, region: null, country: null, grapes: [] })).toBeNull();
    expect(answer({ appellation: 3, region: ["x"], country: "x".repeat(201), grapes: "Nebbiolo" })).toBeNull();
  });
});
