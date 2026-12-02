// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseWineDetails } from "@/lib/wines/details";
import { normaliseForMatch, wineIdentityKey } from "@/lib/wines/identity";

const valid = {
  producer: "  Domaine des Trois Merles ",
  name: "Clos du Verger",
  vintage: 2019,
  appellation: "Gevrey-Chambertin",
  region: " ",
  country: "France",
  grapes: ["Pinot Noir", " ", "pinot noir", "Gamay"],
  colour: "red",
  style: "",
};
const parse = (input: unknown) => parseWineDetails(input, { currentYear: 2026 });

describe("confirmed wine details", () => {
  it("trims text, empties blanks to null and drops repeated grapes", () => {
    expect(parse(valid)).toEqual({
      ok: true,
      wine: {
        producer: "Domaine des Trois Merles",
        name: "Clos du Verger",
        vintage: 2019,
        appellation: "Gevrey-Chambertin",
        region: null,
        country: "France",
        grapes: ["Pinot Noir", "Gamay"],
        colour: "red",
        style: null,
      },
    });
  });

  it("needs a producer and a name", () => {
    const result = parse({ ...valid, producer: " ", name: undefined });
    expect(result).toEqual({
      ok: false,
      errors: { producer: "Add the producer.", name: "Add the wine's name." },
    });
  });

  it("takes null as non-vintage but not a missing vintage", () => {
    const nv = parse({ ...valid, vintage: null });
    expect(nv.ok && nv.wine.vintage).toBeNull();

    const missing = parse({ ...valid, vintage: undefined });
    expect(missing.ok).toBe(false);
    expect(!missing.ok && missing.errors.vintage).toMatch(/non-vintage/);
  });

  it.each([1799, 2028, 2019.5, Number.NaN, "2019"])("refuses %s as a vintage", (vintage) => {
    const result = parse({ ...valid, vintage });
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors)).toEqual(["vintage"]);
  });

  it.each([1800, 2026, 2027])("accepts %s as a vintage", (vintage) => {
    expect(parse({ ...valid, vintage }).ok).toBe(true);
  });

  it("refuses an unknown colour, overlong text and grapes that are not text", () => {
    const result = parse({ ...valid, colour: "purple", country: "x".repeat(201), grapes: [1, 2] });
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors).sort()).toEqual(["colour", "country", "grapes"]);
  });

  it("treats a missing colour and missing grapes as unknown, not as mistakes", () => {
    const result = parse({ producer: "A", name: "B", vintage: null });
    expect(result).toEqual({
      ok: true,
      wine: {
        producer: "A",
        name: "B",
        vintage: null,
        appellation: null,
        region: null,
        country: null,
        grapes: [],
        colour: null,
        style: null,
      },
    });
  });

  it("refuses something that is not an object", () => {
    expect(parse("a wine").ok).toBe(false);
    expect(parse(null).ok).toBe(false);
  });
});

describe("wine identity", () => {
  it("ignores case, accents, punctuation and spacing", () => {
    expect(normaliseForMatch("  Château d'Ormée ")).toBe("chateau d ormee");
    expect(wineIdentityKey({ producer: "Bodegas Peñalara", name: "Gran Reserva", vintage: 2012 })).toBe(
      wineIdentityKey({ producer: "bodegas penalara", name: "GRAN  RESERVA.", vintage: 2012 }),
    );
  });

  it("keeps vintages apart, and non-vintage apart from any year", () => {
    const wine = { producer: "A", name: "B" };
    expect(wineIdentityKey({ ...wine, vintage: 2019 })).not.toBe(wineIdentityKey({ ...wine, vintage: 2020 }));
    expect(wineIdentityKey({ ...wine, vintage: null })).not.toBe(wineIdentityKey({ ...wine, vintage: 2020 }));
    expect(wineIdentityKey({ ...wine, vintage: null })).toBe(wineIdentityKey({ ...wine, vintage: null }));
  });
});
