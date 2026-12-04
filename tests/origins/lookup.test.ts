// @vitest-environment node
import { describe, expect, it } from "vitest";
import { STUB_FIXTURES } from "@/lib/ai/stub";
import {
  COUNTRY_NAMES,
  WIDE_AREAS,
  isValidCoordinates,
  isWholeArea,
  knownCountry,
  lookupOrigin,
  samePlace,
  wholeAreaOrigin,
} from "@/lib/origins/lookup";
import { AREA_POINTS, ORIGIN_ROWS } from "@/lib/origins/table";
import { normaliseForMatch } from "@/lib/wines/identity";

describe("the bundled table of places", () => {
  it("has at least 150 appellations and regions", () => {
    expect(ORIGIN_ROWS.length).toBeGreaterThanOrEqual(150);
  });

  it("covers the world, not one corner of it", () => {
    const countries = new Set(ORIGIN_ROWS.map(([, country]) => country));
    expect(countries.size).toBeGreaterThanOrEqual(15);
    for (const country of ["France", "Italy", "Spain", "United States", "Argentina", "Australia", "South Africa"]) {
      expect(countries, country).toContain(country);
    }
  });

  it("gives every row a real point and a country the lookup knows", () => {
    for (const [name, country, lat, lng] of ORIGIN_ROWS) {
      expect(isValidCoordinates({ lat, lng }), name).toBe(true);
      expect(Object.keys(COUNTRY_NAMES), name).toContain(country);
    }
  });

  it("puts each row in the right part of the world for its country", () => {
    const south = new Set(["Argentina", "Chile", "Uruguay", "Australia", "New Zealand", "South Africa"]);
    const west = new Set(["United States", "Canada", "Mexico", "Argentina", "Chile", "Uruguay"]);
    for (const [name, country, lat, lng] of ORIGIN_ROWS) {
      expect(lat < 0, `${name} latitude`).toBe(south.has(country));
      if (west.has(country)) expect(lng, `${name} longitude`).toBeLessThan(-50);
      if (["Australia", "New Zealand"].includes(country)) expect(lng, `${name} longitude`).toBeGreaterThan(110);
    }
  });

  it("never names one place twice in a country", () => {
    const seen = new Set<string>();
    for (const [name, country, , , aliases = []] of ORIGIN_ROWS) {
      for (const one of [name, ...aliases]) {
        const key = `${country}|${normaliseForMatch(one)}`;
        expect(seen.has(key), `${one} (${country})`).toBe(false);
        seen.add(key);
      }
    }
  });

  it("finds every row by its own name and by each of its other names", () => {
    for (const [name, country, lat, lng, aliases = []] of ORIGIN_ROWS) {
      for (const one of [name, ...aliases]) {
        expect(lookupOrigin({ appellation: one, country }), one).toMatchObject({ name, country, lat, lng });
      }
    }
  });

  it("agrees with the stub's sample wines about where their appellations are", () => {
    for (const { id, label, research } of STUB_FIXTURES) {
      if (!label.appellation || !research.origin) continue;
      const found = lookupOrigin(label);
      expect(found, id).not.toBeNull();
      expect(Math.abs(found!.lat - research.origin.lat), id).toBeLessThan(0.25);
      expect(Math.abs(found!.lng - research.origin.lng), id).toBeLessThan(0.25);
    }
  });
});

describe("looking up a wine's place", () => {
  const staRita = { name: "Sta. Rita Hills", country: "United States", lat: 34.65, lng: -120.25 };

  it("finds an appellation by the name on the label", () => {
    expect(lookupOrigin({ appellation: "Barolo", region: "Piedmont", country: "Italy" })).toEqual({
      name: "Barolo",
      country: "Italy",
      lat: 44.61,
      lng: 7.94,
      matched: "appellation",
    });
  });

  it.each(["Sta. Rita Hills", "Santa Rita Hills", "STA RITA HILLS", "Sta. Rita Hills AVA", "  sta.  rita hills "])(
    "finds Sta. Rita Hills written as %j",
    (appellation) => {
      expect(lookupOrigin({ appellation, region: "California", country: "USA" })).toMatchObject(staRita);
    },
  );

  it.each([
    ["St-Julien", "Saint-Julien"],
    ["Saint Julien", "Saint-Julien"],
    ["St. Emilion", "Saint-Émilion"],
    ["Mt. Veeder", "Mount Veeder"],
    ["Saint Helena", "St. Helena"],
    ["Cote Rotie", "Côte-Rôtie"],
    ["CHATEAUNEUF DU PAPE", "Châteauneuf-du-Pape"],
    ["Rias Baixas", "Rías Baixas"],
    ["Stag's Leap District", "Stags Leap District"],
    ["Hawkes Bay", "Hawke's Bay"],
    ["Barbera d’Asti", "Asti"],
    ["Bourgogne", "Burgundy"],
    ["Valle de Uco", "Uco Valley"],
    ["Amarone della Valpolicella", "Valpolicella"],
    ["Sherry", "Jerez"],
  ])("sees through spelling: %s is %s", (appellation, name) => {
    expect(lookupOrigin({ appellation })?.name).toBe(name);
  });

  it.each([
    ["Appellation Sancerre Contrôlée", "Sancerre"],
    ["Appellation d'Origine Protégée Chinon", "Chinon"],
    ["Barolo DOCG", "Barolo"],
    ["Rioja DOCa", "Rioja"],
    ["Denominación de Origen Ribera del Duero", "Ribera del Duero"],
    ["Pauillac AOC", "Pauillac"],
  ])("ignores the words a label wraps around the place: %s", (appellation, name) => {
    expect(lookupOrigin({ appellation })?.name).toBe(name);
  });

  it.each([
    ["Gevrey-Chambertin 1er Cru", "Gevrey-Chambertin"],
    ["Chablis Grand Cru", "Chablis"],
    ["Saint-Émilion Grand Cru", "Saint-Émilion"],
    ["Beaujolais-Villages", "Beaujolais"],
    ["Côtes du Rhône Villages", "Côtes du Rhône"],
    ["Soave Classico", "Soave"],
    ["Valpolicella Classico Superiore", "Valpolicella"],
  ])("drops a tier when the place has no row of its own: %s", (appellation, name) => {
    expect(lookupOrigin({ appellation })?.name).toBe(name);
  });

  it("keeps a tier that is a place of its own", () => {
    expect(lookupOrigin({ appellation: "Chianti Classico" })?.name).toBe("Chianti Classico");
    expect(lookupOrigin({ appellation: "Chianti Classico Riserva DOCG" })?.name).toBe("Chianti Classico");
    expect(lookupOrigin({ appellation: "Chianti" })?.name).toBe("Chianti");
  });

  it("tells apart places with similar names", () => {
    expect(lookupOrigin({ appellation: "Vino Nobile di Montepulciano" })?.name).toBe("Vino Nobile di Montepulciano");
    expect(lookupOrigin({ appellation: "Montepulciano d'Abruzzo" })?.name).toBe("Abruzzo");
    expect(lookupOrigin({ appellation: "Hermitage" })?.name).toBe("Hermitage");
    expect(lookupOrigin({ appellation: "Crozes-Hermitage" })?.name).toBe("Crozes-Hermitage");
  });

  it("reads the parts of a place written with a comma", () => {
    expect(lookupOrigin({ appellation: "Oakville, Napa Valley" })?.name).toBe("Oakville");
    expect(lookupOrigin({ appellation: "Somewhere small, Napa Valley" })?.name).toBe("Napa Valley");
  });

  it("falls back to the region when the appellation is unknown or missing", () => {
    expect(lookupOrigin({ appellation: "Vin de France", region: "Languedoc", country: "France" })).toMatchObject({
      name: "Languedoc",
      matched: "region",
    });
    expect(lookupOrigin({ appellation: null, region: "California", country: "United States" })).toMatchObject({
      name: "California",
      matched: "region",
    });
  });

  it("prefers the appellation to the region", () => {
    expect(lookupOrigin({ appellation: "Uco Valley", region: "Mendoza", country: "Argentina" })).toMatchObject({
      name: "Uco Valley",
      matched: "appellation",
    });
  });

  it("gives no point for a country alone, or for nothing", () => {
    expect(lookupOrigin({ appellation: null, region: null, country: "France" })).toBeNull();
    expect(lookupOrigin({ appellation: "France", country: "France" })).toBeNull();
    expect(lookupOrigin({})).toBeNull();
    expect(lookupOrigin({ appellation: "  ", region: "" })).toBeNull();
  });

  it("gives no point for a place it does not have", () => {
    expect(lookupOrigin({ appellation: "Clos Imaginaire", region: "Nowhere", country: "France" })).toBeNull();
    expect(lookupOrigin({ appellation: "AOC" })).toBeNull();
  });

  it("only counts places in the wine's country, when it knows the country", () => {
    expect(lookupOrigin({ appellation: "Champagne", country: "France" })?.name).toBe("Champagne");
    expect(lookupOrigin({ appellation: "Champagne", country: "United States" })).toBeNull();
    expect(lookupOrigin({ appellation: "Champagne", region: "California", country: "USA" })).toMatchObject({
      name: "California",
      matched: "region",
    });
  });

  it("ignores a country it does not know, and knows the usual other names", () => {
    expect(lookupOrigin({ appellation: "Barolo", country: "Somewhere" })?.name).toBe("Barolo");
    expect(lookupOrigin({ appellation: "Barolo", country: "Italia" })?.name).toBe("Barolo");
    expect(knownCountry("U.S.A.")).toBe("United States");
    expect(knownCountry("england")).toBe("United Kingdom");
    expect(knownCountry("España")).toBe("Spain");
    expect(knownCountry("Atlantis")).toBeNull();
    expect(knownCountry(null)).toBeNull();
  });
});

describe("a whole state or country", () => {
  it.each([
    { appellation: "California" },
    { appellation: "California AVA", region: null, country: "USA" },
    { appellation: null, region: "Oregon", country: "United States" },
    { appellation: "Vin de France", country: "France" },
    { appellation: "South Eastern Australia" },
    { appellation: "France" },
    { appellation: null, region: "España" },
    { appellation: " ", region: "", country: "Portugal" },
  ])("is a whole area: %o", (place) => {
    expect(isWholeArea(place)).toBe(true);
  });

  it.each([
    { appellation: "Napa Valley", region: "California", country: "United States" },
    { appellation: "Sta. Rita Hills", region: "California" },
    { appellation: null, region: "Sonoma County", country: "USA" },
    { appellation: "Vale Inventado", country: "Portugal" },
    { appellation: null, region: null, country: null },
    {},
  ])("is not a whole area: %o", (place) => {
    expect(isWholeArea(place)).toBe(false);
  });

  it("has the table's point for the states it lists, so they never wait on research", () => {
    expect(lookupOrigin({ appellation: "California", country: "USA" })).toMatchObject({ name: "California", lat: 37, lng: -120 });
  });
});

describe("the shared point for a whole state or country", () => {
  it("is one point and one name for every wine that is simply that area", () => {
    const california = { name: "California", lat: 37, lng: -120 };
    expect(wholeAreaOrigin({ appellation: "California", country: "USA" })).toEqual(california);
    expect(wholeAreaOrigin({ appellation: "California AVA" })).toEqual(california);
    expect(wholeAreaOrigin({ appellation: null, region: "California", country: "United States" })).toEqual(california);
  });

  it("names the area as the map shows it", () => {
    expect(wholeAreaOrigin({ appellation: "Washington State" })?.name).toBe("Washington");
    expect(wholeAreaOrigin({ appellation: "New York State" })?.name).toBe("New York");
    expect(wholeAreaOrigin({ appellation: "American", country: "USA" })?.name).toBe("United States");
    expect(wholeAreaOrigin({ appellation: "Vin de France", country: "France" })?.name).toBe("France");
    expect(wholeAreaOrigin({ appellation: null, region: "España" })?.name).toBe("Spain");
    expect(wholeAreaOrigin({ appellation: " ", region: "", country: "USA" })?.name).toBe("United States");
  });

  it("is nothing for a narrower place, no place, or a country it has no point for", () => {
    expect(wholeAreaOrigin({ appellation: "Napa Valley", region: "California", country: "USA" })).toBeNull();
    expect(wholeAreaOrigin({ appellation: null, region: null, country: null })).toBeNull();
    expect(wholeAreaOrigin({ country: "Japan" })).toBeNull();
  });

  it("has a point for every whole area and every country the table knows, and agrees with the table where both list one", () => {
    for (const name of [...WIDE_AREAS, ...Object.keys(COUNTRY_NAMES)]) {
      const area = wholeAreaOrigin({ appellation: name });
      expect(area, name).not.toBeNull();
      expect(isValidCoordinates(area), name).toBe(true);
    }
    for (const [name, , lat, lng] of ORIGIN_ROWS) {
      if (AREA_POINTS[name]) expect(AREA_POINTS[name], name).toEqual([lat, lng]);
    }
  });
});

describe("helpers", () => {
  it("accepts only points that can go on a map", () => {
    expect(isValidCoordinates({ lat: 44.61, lng: 7.94 })).toBe(true);
    expect(isValidCoordinates({ lat: -90, lng: 180 })).toBe(true);
    expect(isValidCoordinates({ lat: 144, lng: 7 })).toBe(false);
    expect(isValidCoordinates({ lat: 44, lng: -181 })).toBe(false);
    expect(isValidCoordinates({ lat: Number.NaN, lng: 7 })).toBe(false);
    expect(isValidCoordinates({ lat: "44", lng: 7 })).toBe(false);
    expect(isValidCoordinates(null)).toBe(false);
  });

  it("knows when two sets of details name the same place", () => {
    const place = { appellation: "Saint-Émilion", region: "Bordeaux", country: "France" };
    expect(samePlace(place, { appellation: "saint emilion", region: "BORDEAUX", country: "France" })).toBe(true);
    expect(samePlace(place, { ...place, appellation: "Pomerol" })).toBe(false);
    expect(samePlace({ appellation: null }, { appellation: "" })).toBe(true);
  });
});
