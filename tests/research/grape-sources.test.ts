// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStubProvider } from "@/lib/ai/stub";
import type { AiProvider } from "@/lib/ai/types";
import { grapeSourcesFrom, parseLabelRead } from "@/lib/ai/openai/mapping";
import { LABEL_SCHEMA, READ_LABEL_INSTRUCTIONS, RESEARCH_SCHEMA, researchInstructions } from "@/lib/ai/openai/requests";
import { createWine, getLatestResearch, getWine } from "@/lib/db";
import { researchAndStore } from "@/lib/research/pipeline";
import { researchReport } from "@/lib/research/report";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

describe("what the model is asked about a wine's place", () => {
  it("asks the label for the sub-region and the vineyard, and never a narrower appellation", () => {
    const schema = LABEL_SCHEMA as { properties: Record<string, unknown>; required: string[] };
    expect(schema.required).toEqual(expect.arrayContaining(["subRegion", "vineyard"]));
    expect(READ_LABEL_INSTRUCTIONS).toContain("Never give a narrower appellation than the label prints");
  });

  it("asks research where the grapes come from, only for a wine labeled with a whole state or country", () => {
    const schema = RESEARCH_SCHEMA as { properties: Record<string, unknown>; required: string[] };
    expect(schema.required).toContain("grapeSources");
    const rules = researchInstructions(2026);
    expect(rules).toContain("never give it a narrower appellation, sub-region or vineyard");
    expect(rules).toContain("grapeSources");
  });

  it("reads the sub-region and the vineyard off a label, and leaves them out when it gives none", () => {
    const read = parseLabelRead(
      JSON.stringify({ producer: "A", name: "B", vintage: 2020, appellation: "Barolo", subRegion: " Langhe ", vineyard: "Cannubi", grapes: [] }),
      2026,
    );
    expect(read).toMatchObject({ subRegion: "Langhe", vineyard: "Cannubi" });
    const none = parseLabelRead(JSON.stringify({ producer: "A", name: "B", vintage: 2020, subRegion: " ", vineyard: null, grapes: [] }), 2026);
    expect(none).not.toHaveProperty("subRegion");
    expect(none).not.toHaveProperty("vineyard");
  });

  it("keeps each area once, with a source only when it is a web page, and no more than five", () => {
    expect(
      grapeSourcesFrom([
        { area: " Sonoma County ", source: { title: "Winery page", url: "https://example.com/a" } },
        { area: "sonoma county", source: null },
        { area: "Lodi", source: { title: "Bad", url: "javascript:alert(1)" } },
        { area: "", source: null },
        "Napa",
        { area: "Mendocino", source: { title: "", url: "https://example.org/m" } },
        { area: "Lake County", source: null },
        { area: "Paso Robles", source: null },
        { area: "Monterey", source: null },
      ]),
    ).toEqual([
      { area: "Sonoma County", source: { title: "Winery page", url: "https://example.com/a" } },
      { area: "Lodi", source: null },
      { area: "Mendocino", source: { title: "example.org", url: "https://example.org/m" } },
      { area: "Lake County", source: null },
      { area: "Paso Robles", source: null },
    ]);
    expect(grapeSourcesFrom(null)).toEqual([]);
  });
});

describe("where the grapes come from, stored with the research", () => {
  let temp: TempDatabase;
  beforeEach(() => {
    temp = openTempDatabase();
  });
  afterEach(() => temp.cleanup());

  const stub = createStubProvider();

  it("is kept for a wine labeled with a whole state, and its place is not narrowed", async () => {
    const wine = createWine(temp.db, {
      producer: "Harbor Light Cellars",
      name: "Coastline Cabernet Sauvignon",
      vintage: 2021,
      appellation: "California",
      country: "United States",
    });
    await researchAndStore(temp.db, wine.id, { provider: stub });
    expect(getLatestResearch(temp.db, wine.id)?.grapeSources.map((entry) => entry.area)).toEqual(["Sonoma County", "Lodi"]);
    expect(getWine(temp.db, wine.id)).toMatchObject({ appellation: "California", subRegion: null, vineyard: null, region: null });
    expect(researchReport(temp.db, wine.id).research?.grapeSources?.map((entry) => entry.area)).toEqual(["Sonoma County", "Lodi"]);
  });

  it("is dropped for a wine whose place is narrower than that", async () => {
    const provider: AiProvider = {
      ...stub,
      researchWine: async (w) => ({ ...(await stub.researchWine(w)), grapeSources: [{ area: "Sonoma County", source: null }] }),
    };
    const wine = createWine(temp.db, { producer: "Tidewater Cellars", name: "Fog Line Pinot Noir", vintage: 2021, appellation: "Sta. Rita Hills" });
    await researchAndStore(temp.db, wine.id, { provider });
    expect(getLatestResearch(temp.db, wine.id)?.grapeSources).toEqual([]);
  });
});
