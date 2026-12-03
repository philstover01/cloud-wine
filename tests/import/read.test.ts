// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_IMPORT_BOTTLES, decodeImportBytes, detectSource, readImport } from "@/lib/import/read";

// Small sample files written for these tests; the wines and producers are invented.
const sample = (name: string) => fs.readFileSync(path.join(__dirname, "samples", name), "utf8");
const read = (text: string) => {
  const result = readImport(text, { currentYear: 2026 });
  if (!result.ok) throw new Error(result.error);
  return result;
};

describe("which app a file came from", () => {
  it("knows CellarTracker and InVintory by their headings", () => {
    expect(detectSource(["iWine", "Vintage", "Wine", "Producer"])).toBe("cellartracker");
    expect(detectSource(["Vintage", "Wine", "Locale", "Producer"])).toBe("cellartracker");
    expect(detectSource(["Wine Name", "Vintage", "Producer"])).toBe("invintory");
    expect(detectSource(["Producer", "Name", "Vintage", "Storage Name"])).toBe("invintory");
    expect(detectSource(["Producer", "Name", "Year"])).toBe("other");
  });
});

describe("a CellarTracker export", () => {
  const result = read(sample("cellartracker.csv"));
  const wine = (producer: string, vintage: number | null = null) =>
    result.wines.filter((one) => one.wine.producer === producer && (vintage === null || one.wine.vintage === vintage));

  it("is recognised, with the columns it was read from", () => {
    expect(result.source).toBe("cellartracker");
    expect(result.columns).toEqual(
      expect.arrayContaining([
        { field: "producer", heading: "Producer" },
        { field: "name", heading: "Wine" },
        { field: "vintage", heading: "Vintage" },
        { field: "quantity", heading: "Quantity" },
        { field: "grapes", heading: "Varietal" },
        { field: "colour", heading: "Color" },
        { field: "category", heading: "Category" },
      ]),
    );
  });

  it("takes the producer off the front of the wine's name and maps every field", () => {
    expect(wine("Castello Vennaro")[0]).toEqual({
      wine: {
        producer: "Castello Vennaro",
        name: 'Chianti Classico Riserva "Rocche Alte"',
        vintage: 2019,
        appellation: "Chianti Classico",
        region: "Tuscany",
        country: "Italy",
        grapes: ["Sangiovese"],
        colour: "red",
        style: "still",
      },
      label: 'Castello Vennaro Chianti Classico Riserva "Rocche Alte" 2019',
      quantity: 6,
      rows: [4],
    });
  });

  it("reads the year 1001 as non-vintage, a blend as no grapes, and the style from the category", () => {
    expect(wine("Maison Beauregard-Lys")[0].wine).toMatchObject({
      name: "Champagne Brut Réserve",
      vintage: null,
      grapes: [],
      colour: "white",
      style: "sparkling",
    });
    expect(wine("Weingut Lindenhof")[0].wine).toMatchObject({ appellation: null, style: "sweet", colour: "white" });
  });

  it("adds up rows of the same wine, whatever the bottle size", () => {
    const [gevrey] = wine("Domaine Vauclair-Morin");
    expect(gevrey.quantity).toBe(4);
    expect(gevrey.rows).toEqual([2, 8]);
  });

  it("names a wine whose title is only its producer after its designation", () => {
    expect(wine("Quinta da Pedra Alta", 2011)[0].wine).toMatchObject({ name: "Vintage Port", style: "fortified", grapes: [] });
  });

  it("leaves out rows it cannot read, and says why", () => {
    expect(result.skipped).toEqual([
      { row: 6, label: "Mas des Cigalons Côtes de Provence Rosé 2025", reason: "No bottles of it in the cellar." },
      { row: 7, label: "Quinta da Pedra Alta Douro Reserva 20l6", reason: "The vintage is not a year." },
    ]);
    expect(result.wines).toHaveLength(5);
    expect(result.bottles).toBe(14);
  });
});

describe("an InVintory export", () => {
  it("grouped by bottle: one bottle for each row", () => {
    const result = read(sample("invintory.csv"));
    expect(result.source).toBe("invintory");
    expect(result.wines.map((one) => [one.label, one.quantity])).toEqual([
      ["Hollow Creek Estate Pinot Noir 2021", 2],
      ["Maison Beauregard-Lys Blanc de Blancs Brut NV", 1],
      ['Bodega Cerro Blanco Tinto "Las Terrazas" 2019', 1],
      ["Ktima Aspros Lofos Assyrtiko 2023", 1],
    ]);
    expect(result.wines[0].wine).toEqual({
      producer: "Hollow Creek Estate",
      name: "Pinot Noir",
      vintage: 2021,
      appellation: null,
      region: "Willamette Valley",
      country: "United States",
      grapes: ["Pinot Noir"],
      colour: "red",
      style: null,
    });
    expect(result.wines[1].wine).toMatchObject({ vintage: null, colour: null, style: "sparkling" });
    expect(result.wines[2].wine.grapes).toEqual(["Malbec", "Cabernet Franc"]);
    expect(result.skipped).toEqual([{ row: 7, label: "Late Harvest Sémillon 2017", reason: "There is no producer." }]);
  });

  it("grouped by label: the quantity column, with semicolons between fields", () => {
    const result = read(sample("invintory-by-label.csv"));
    expect(result.source).toBe("invintory");
    expect(result.wines.map((one) => [one.label, one.quantity])).toEqual([
      ["Hollow Creek Estate Pinot Noir 2021", 3],
      ["Maison Beauregard-Lys Blanc de Blancs Brut NV", 1],
    ]);
    expect(result.columns).toContainEqual({ field: "quantity", heading: "Quantity" });
  });
});

describe("any other file", () => {
  it("is read by loose headings, tab separated too", () => {
    const result = read("Winery\tLabel\tYear\tQty\tColour\nCasa Aldaba\tGarnacha Vieja\t2020\t2\tRed\n");
    expect(result.source).toBe("other");
    expect(result.wines).toHaveLength(1);
    expect(result.wines[0]).toMatchObject({ quantity: 2, wine: { producer: "Casa Aldaba", name: "Garnacha Vieja", vintage: 2020, colour: "red" } });
  });

  it("treats spelling differences as the same wine", () => {
    const result = read("Producer,Name,Vintage\nChâteau d'Ormée,Cuvée Élise,2016\nchateau d ormee,CUVEE ELISE,2016\n");
    expect(result.wines).toHaveLength(1);
    expect(result.wines[0].quantity).toBe(2);
  });

  it("leaves out a vintage out of range and a quantity that is not a number", () => {
    const result = read("Producer,Name,Vintage,Quantity\nCasa Aldaba,Tinto,1492,1\nCasa Aldaba,Blanco,2022,a few\nCasa Aldaba,Rosado,2031,1\n");
    expect(result.wines).toHaveLength(0);
    expect(result.skipped.map((row) => row.reason)).toEqual([
      "The vintage should be a year between 1800 and 2027.",
      "The number of bottles is not a whole number.",
      "The vintage should be a year between 1800 and 2027.",
    ]);
  });

  it("refuses a file that is not a cellar, in plain words", () => {
    const refused = (text: string) => {
      const result = readImport(text);
      return result.ok ? null : result.error;
    };
    expect(refused("")).toBe("There are no bottles in this file.");
    expect(refused("Producer,Name,Vintage\n")).toBe("There are no bottles in this file.");
    expect(refused("Date,Amount\n2026-01-01,12\n")).toMatch(/does not look like a cellar/);
    expect(refused("Wine Name,Vintage\nTinto,2020\n")).toBe("There is no column for the producer in this file.");
    expect(refused("Producer,Name\nCasa Aldaba,Tinto\n")).toBe("There is no column for the vintage in this file.");
    expect(refused('Producer,Name,Vintage\n"Casa Aldaba,Tinto,2020\n')).toMatch(/never closed/);
    expect(refused("bottle_id,wine_id,producer,name,vintage,status,added_at\n1,1,Casa Aldaba,Tinto,2020,consumed,2026-01-01T00:00:00.000Z\n")).toMatch(
      /Cloud Wine log/,
    );
    expect(refused(`Producer,Name,Vintage,Quantity\n${"Casa Aldaba,Tinto,2020,999\n".repeat(6)}`)).toMatch(
      new RegExp(`more than ${MAX_IMPORT_BOTTLES.toLocaleString("en")} bottles`),
    );
  });
});

describe("the text of a file", () => {
  it("is read as UTF-8, or as Windows-1252 when it is not UTF-8", () => {
    expect(decodeImportBytes(new TextEncoder().encode("Côte-Rôtie"))).toBe("Côte-Rôtie");
    // "Côte" as older Windows software writes it: ô is the single byte 0xF4.
    expect(decodeImportBytes(new Uint8Array([0x43, 0xf4, 0x74, 0x65]))).toBe("Côte");
  });
});
