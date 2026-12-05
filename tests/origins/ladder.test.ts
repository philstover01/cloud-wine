// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  aboutThePlace,
  findNode,
  flattenPlaces,
  ladderLine,
  pathStartsWith,
  placeLadder,
  placePath,
  placeTree,
} from "@/lib/origins/ladder";
import { COUNTRY_NAMES, findPlace, isBroadlyLabeled, lookupOrigin, placeChain } from "@/lib/origins/lookup";
import { PLACES } from "@/lib/origins/table";
import { detailsToFill } from "@/lib/wines/from-research";

const names = (place: Parameters<typeof placeLadder>[0]) => placeLadder(place).map((rung) => rung.name);

describe("the table's places and their parents", () => {
  it("gives every place a chain of parents in its own country that ends at the country", () => {
    const byName = new Map(PLACES.map((place) => [`${place.country}|${place.name}`, place]));
    for (const place of PLACES) {
      const seen = new Set<string>();
      let step = place;
      while (step.parent !== null) {
        expect(seen.has(step.name), `${place.name}: a loop at ${step.name}`).toBe(false);
        seen.add(step.name);
        const parent = byName.get(`${place.country}|${step.parent}`);
        expect(parent, `${place.name}: no parent "${step.parent}" in ${place.country}`).toBeDefined();
        step = parent!;
      }
      expect(Object.keys(COUNTRY_NAMES), place.name).toContain(place.country);
      expect(placeChain(place).at(-1)).toBe(place);
      expect(placeChain(place)[0].parent).toBeNull();
    }
  });

  it("goes deep where wine is labeled in depth", () => {
    const depth = (name: string, country: string) => placeChain(findPlace(name, country)!).length;
    expect(PLACES.length).toBeGreaterThanOrEqual(600);
    expect(depth("Sta. Rita Hills", "United States")).toBe(5);
    expect(depth("Fort Ross-Seaview", "United States")).toBe(6);
    expect(depth("Gualtallary", "Argentina")).toBe(4);
    expect(depth("Musigny", "France")).toBe(5);
    expect(depth("Brunello di Montalcino", "Italy")).toBe(3);
  });

  it("knows the nested appellations of the places Phil named", () => {
    const parents = (name: string, country = "United States") => placeChain(findPlace(name, country)!).map((p) => p.name);
    expect(parents("Sta. Rita Hills")).toEqual(["California", "Central Coast", "Santa Barbara County", "Santa Ynez Valley", "Sta. Rita Hills"]);
    for (const district of ["Ballard Canyon", "Los Olivos District", "Happy Canyon of Santa Barbara"]) {
      expect(parents(district).slice(0, -1)).toEqual(["California", "Central Coast", "Santa Barbara County", "Santa Ynez Valley"]);
    }
    expect(parents("Adelaida District")).toEqual(["California", "Central Coast", "Paso Robles", "Adelaida District"]);
    expect(parents("Oakville")).toEqual(["California", "North Coast", "Napa Valley", "Oakville"]);
    expect(parents("Santa Maria Valley")).toEqual(["California", "Central Coast", "Santa Barbara County", "Santa Maria Valley"]);
    expect(parents("Dundee Hills")).toEqual(["Oregon", "Willamette Valley", "Dundee Hills"]);
    expect(parents("Red Mountain")).toEqual(["Washington", "Columbia Valley", "Yakima Valley", "Red Mountain"]);
    expect(parents("Brunello di Montalcino", "Italy")).toEqual(["Tuscany", "Montalcino", "Brunello di Montalcino"]);
    expect(parents("Pauillac", "France")).toEqual(["Bordeaux", "Médoc", "Haut-Médoc", "Pauillac"]);
  });

  it("writes every line about a place in a sentence or two of its own", () => {
    const abouts = PLACES.filter((place) => place.about !== null);
    expect(abouts.length).toBeGreaterThanOrEqual(150);
    for (const { name, about } of abouts) {
      expect(about!.length, name).toBeLessThanOrEqual(220);
      expect(about, name).toMatch(/^[A-Z].*\.$/);
    }
    expect(new Set(abouts.map((place) => place.about)).size).toBe(abouts.length);
  });

  it("pins a wine at the most specific rung the table knows", () => {
    expect(lookupOrigin({ appellation: "Somewhere Unknown", subRegion: "Santa Ynez Valley", region: "California" })).toMatchObject({
      name: "Santa Ynez Valley",
      matched: "subRegion",
    });
    expect(lookupOrigin({ subRegion: "Montalcino", region: "Tuscany", country: "Italy" })?.name).toBe("Montalcino");
  });
});

describe("a wine's place as a ladder", () => {
  it("fills in the rungs a wine does not name from the table", () => {
    expect(names({ appellation: "Sta. Rita Hills", region: "California", country: "USA" })).toEqual([
      "United States",
      "California",
      "Central Coast",
      "Santa Barbara County",
      "Santa Ynez Valley",
      "Sta. Rita Hills",
    ]);
    expect(names({ appellation: "Brunello di Montalcino DOCG", country: "Italy", vineyard: "Vigna Piaggia" })).toEqual([
      "Italy",
      "Tuscany",
      "Montalcino",
      "Brunello di Montalcino",
      "Vigna Piaggia",
    ]);
  });

  it("finds the country from the table when the wine does not say", () => {
    expect(names({ appellation: "Pauillac" })).toEqual(["France", "Bordeaux", "Médoc", "Haut-Médoc", "Pauillac"]);
  });

  it("keeps a narrower place the table does not know, under the deepest one it does", () => {
    expect(names({ appellation: "Clos Imaginaire", region: "Burgundy", country: "France" })).toEqual(["France", "Burgundy", "Clos Imaginaire"]);
  });

  it("is the wine's own words when the table knows none of its places", () => {
    expect(names({ appellation: "Vale Inventado", subRegion: "Serra", region: "Norte", country: "Portugal" })).toEqual([
      "Portugal",
      "Norte",
      "Serra",
      "Vale Inventado",
    ]);
    expect(names({ country: "Japan" })).toEqual(["Japan"]);
    expect(names({})).toEqual([]);
  });

  it("never goes below what a broadly labeled wine names", () => {
    expect(names({ appellation: "California", country: "United States" })).toEqual(["United States", "California"]);
  });

  it("reads as one line and says something about the most specific place it can", () => {
    const ladder = placeLadder({ appellation: "Los Olivos District", country: "USA" });
    expect(ladderLine(ladder)).toBe("United States › California › Central Coast › Santa Barbara County › Santa Ynez Valley › Los Olivos District");
    // Los Olivos District has no line of its own, so the valley's is used.
    expect(aboutThePlace(ladder)?.name).toBe("Santa Ynez Valley");
    expect(aboutThePlace(placeLadder({ country: "France" }))).toBeNull();
  });

  it("is the wine's path for browsing, without the vineyard", () => {
    expect(placePath({ appellation: "Barolo", vineyard: "Cannubi" })).toEqual(["Italy", "Piedmont", "Langhe", "Barolo"]);
    expect(pathStartsWith(["Italy", "Piedmont", "Langhe"], ["italy", "PIEDMONT"])).toBe(true);
    expect(pathStartsWith(["Italy"], ["Italy", "Piedmont"])).toBe(false);
    expect(pathStartsWith(["Italy"], [])).toBe(true);
  });
});

describe("browsing by place", () => {
  const tree = placeTree([
    { path: placePath({ appellation: "Sta. Rita Hills" }), count: 3 },
    { path: placePath({ appellation: "Ballard Canyon" }), count: 1 },
    { path: placePath({ region: "California", country: "united states" }), count: 2 },
    { path: placePath({ appellation: "Barolo" }), count: 4 },
    { path: [], count: 9 },
  ]);

  it("counts at every rung, A to Z, merging spellings", () => {
    expect(flattenPlaces(tree).map(({ name, depth, count, own }) => [name, depth, count, own])).toEqual([
      ["Italy", 0, 4, 0],
      ["Piedmont", 1, 4, 0],
      ["Langhe", 2, 4, 0],
      ["Barolo", 3, 4, 4],
      ["United States", 0, 6, 0],
      ["California", 1, 6, 2],
      ["Central Coast", 2, 4, 0],
      ["Santa Barbara County", 3, 4, 0],
      ["Santa Ynez Valley", 4, 4, 0],
      ["Ballard Canyon", 5, 1, 1],
      ["Sta. Rita Hills", 5, 3, 3],
    ]);
  });

  it("finds a place by its path, whatever the spelling", () => {
    expect(findNode(tree, ["united states", "california", "central coast"])?.count).toBe(4);
    expect(findNode(tree, ["United States", "Oregon"])).toBeNull();
    expect(findNode(tree, ["Italy", "Piedmont"])?.path).toEqual(["Italy", "Piedmont"]);
  });
});

describe("a wine labeled with a whole state or country", () => {
  it.each([
    [{ appellation: "California" }, true],
    [{ region: "Washington State", appellation: null }, true],
    [{ appellation: "Vin de France", country: "France" }, true],
    [{ region: "Italy" }, true],
    [{ country: "Italy" }, false],
    [{ appellation: "Napa Valley", region: "California" }, false],
  ])("is labeled broadly: %o is %s", (place, broad) => {
    expect(isBroadlyLabeled(place)).toBe(broad);
  });

  it("is never given a narrower appellation, sub-region, region or vineyard by research", () => {
    const wine = { appellation: "California", region: null, country: null, grapes: [] };
    const found = {
      appellation: "Sta. Rita Hills",
      subRegion: "Santa Ynez Valley",
      region: "Central Coast",
      vineyard: "Bien Nacido",
      country: "United States",
      grapes: ["Pinot Noir"],
    };
    expect(detailsToFill(wine, found)).toEqual({ country: "United States", grapes: ["Pinot Noir"] });
    // A wine whose place is simply not known yet is filled as before.
    expect(detailsToFill({ ...wine, appellation: null }, found)).toEqual(found);
  });
});
