import {
  AiError,
  AiPhotoError,
  type AiProvider,
  type CellarBottle,
  type DrinkStatus,
  type LabelImage,
  type LabelReadResult,
  type Occasion,
  type Recommendation,
  type RecommendationPick,
  type ResearchResult,
  type WineDetails,
} from "../types";
import { STUB_FIXTURES, type StubFixture } from "./fixtures";

/**
 * The stub never reads the clock. Where a window has to be counted from "now"
 * (an unknown non-vintage wine), it counts from this year instead.
 */
export const STUB_REFERENCE_YEAR = 2026;

export type StubProviderOptions = {
  /** Overrides `STUB_REFERENCE_YEAR`. */
  referenceYear?: number;
};

const IMAGE_MARKER = "cloud-wine-stub:";

/**
 * A fake label photo that the stub reads as the given fixture.
 * For tests and demo data: `readLabel(stubLabelImage("vennaro-barolo-2016"))`.
 */
export function stubLabelImage(fixtureId: string): LabelImage {
  if (!STUB_FIXTURES.some((f) => f.id === fixtureId)) {
    throw new AiError(`No stub fixture called "${fixtureId}".`);
  }
  return { data: new TextEncoder().encode(IMAGE_MARKER + fixtureId), mediaType: "image/jpeg" };
}

/** Lower-case, strip accents and punctuation, so "Peñalara" matches "penalara". */
function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function wineKey(wine: Pick<WineDetails, "producer" | "name" | "vintage">): string {
  return `${normalise(wine.producer)}|${normalise(wine.name)}|${wine.vintage ?? "nv"}`;
}

/** FNV-1a, 32 bit. Any photo maps to the same fixture every time. */
function hashBytes(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function fixtureForImage(image: LabelImage): StubFixture {
  if (image.data.length === 0) {
    throw new AiPhotoError("The label photo is empty.", { code: "empty_image" });
  }
  if (image.data.length <= IMAGE_MARKER.length + 80) {
    const text = new TextDecoder().decode(image.data);
    if (text.startsWith(IMAGE_MARKER)) {
      const marked = STUB_FIXTURES.find((f) => f.id === text.slice(IMAGE_MARKER.length));
      if (marked) return marked;
    }
  }
  return STUB_FIXTURES[hashBytes(image.data) % STUB_FIXTURES.length];
}

// Rung 4 for wines the stub has never heard of: years after the vintage.
type StyleRule = { label: string; readyFrom: number; peak: number; drinkBy: number };

function styleRule(wine: WineDetails): StyleRule {
  const style = normalise(wine.style ?? "");
  if (/fortified|sweet|dessert/.test(style)) return { label: "a fortified or sweet wine", readyFrom: 3, peak: 10, drinkBy: 25 };
  if (/sparkling/.test(style)) return { label: "a sparkling wine", readyFrom: 0, peak: 1, drinkBy: 3 };
  switch (wine.colour) {
    case "red":
      return { label: "a red", readyFrom: 2, peak: 4, drinkBy: 8 };
    case "white":
      return { label: "a white", readyFrom: 1, peak: 2, drinkBy: 4 };
    case "rose":
      return { label: "a rosé", readyFrom: 0, peak: 1, drinkBy: 2 };
    case "orange":
      return { label: "an orange wine", readyFrom: 1, peak: 3, drinkBy: 5 };
    default:
      return { label: "a wine of unknown style", readyFrom: 1, peak: 3, drinkBy: 6 };
  }
}

function copyWine(wine: WineDetails): WineDetails {
  return { ...wine, grapes: [...wine.grapes] };
}

function copyResearch(result: ResearchResult): ResearchResult {
  return {
    ...result,
    sources: result.sources.map((s) => ({ ...s })),
    origin: result.origin ? { ...result.origin } : null,
    profile: result.profile ? { ...result.profile, foods: [...result.profile.foods] } : null,
    ...(result.price ? { price: { ...result.price, sources: result.price.sources.map((s) => ({ ...s })) } } : {}),
    ...(result.grapeSources
      ? { grapeSources: result.grapeSources.map((entry) => ({ area: entry.area, source: entry.source ? { ...entry.source } : null })) }
      : {}),
  };
}

// Recommendation: prefer Peak and Drink up, leave Hold alone unless asked.
const STATUS_SCORE: Record<DrinkStatus, number> = { peak: 5, drink_up: 5, ready: 3, past: 1, hold: 0 };
const UNRESEARCHED_SCORE = 2;

const STATUS_PHRASE: Record<DrinkStatus, string> = {
  peak: "At its peak",
  drink_up: "Should be opened soon",
  ready: "Ready to drink",
  past: "Past its window, so open it before it fades further",
  hold: "Still young, but you asked",
};

type Pairing = { matches: (wine: WineDetails) => boolean; words: RegExp; phrase: string };

const isSparkling = (wine: WineDetails) => /sparkling/.test(normalise(wine.style ?? ""));

const PAIRINGS: Pairing[] = [
  {
    matches: isSparkling,
    words: /celebrat|toast|birthday|anniversary|aperitif|party|new year|oyster/,
    phrase: "bubbles suit the occasion",
  },
  {
    matches: (w) => w.colour === "red" && !isSparkling(w),
    words: /beef|steak|lamb|roast|burger|barbecue|bbq|mushroom|stew|venison|duck|cheese/,
    phrase: "a red suits the food",
  },
  {
    matches: (w) => w.colour === "white" && !isSparkling(w),
    words: /fish|seafood|shellfish|oyster|chicken|salad|sushi|goat|crab|prawn|shrimp/,
    phrase: "a white suits the food",
  },
  {
    matches: (w) => (w.colour === "rose" || w.colour === "orange") && !isSparkling(w),
    words: /salad|picnic|grill|summer|salmon|lunch|tapas/,
    phrase: "it suits lighter food",
  },
];

function recommendFrom(cellar: CellarBottle[], occasion: Occasion): Recommendation {
  const text = normalise(`${occasion.description} ${occasion.menu ?? ""}`);
  const holdAskedFor = /\b(young|hold|holding)\b/.test(text);
  const maxPicks = Math.max(0, Math.floor(occasion.maxPicks ?? 3));

  const scored = cellar
    .filter((bottle) => holdAskedFor || bottle.status !== "hold")
    .map((bottle) => {
      const pairing = PAIRINGS.find((p) => p.matches(bottle.wine) && p.words.test(text));
      const base = bottle.status ? STATUS_SCORE[bottle.status] : UNRESEARCHED_SCORE;
      return { bottle, pairing, score: base + (pairing ? 2 : 0) };
    })
    .sort((a, b) => b.score - a.score || a.bottle.bottleId - b.bottle.bottleId);

  const picks: RecommendationPick[] = [];
  const winesPicked = new Set<string>();
  for (const { bottle, pairing } of scored) {
    if (picks.length >= maxPicks) break;
    const key = wineKey(bottle.wine);
    if (winesPicked.has(key)) continue; // one bottle of each wine
    winesPicked.add(key);
    const status = bottle.status ? STATUS_PHRASE[bottle.status] : "Not researched yet";
    picks.push({
      bottleId: bottle.bottleId,
      reason: pairing ? `${status}, and ${pairing.phrase}.` : `${status}.`,
    });
  }
  return { picks };
}

/**
 * A deterministic provider for building, testing and demoing the app without
 * signing in to anything. No network, no clock, no randomness: the same input
 * always gives the same answer.
 */
export function createStubProvider(options: StubProviderOptions = {}): AiProvider {
  const referenceYear = options.referenceYear ?? STUB_REFERENCE_YEAR;
  const byWine = new Map(STUB_FIXTURES.map((f) => [wineKey(f.label), f]));

  return {
    name: "stub",

    async readLabel(image: LabelImage): Promise<LabelReadResult> {
      return copyWine(fixtureForImage(image).label);
    },

    async researchWine(wine: WineDetails): Promise<ResearchResult> {
      const known = byWine.get(wineKey(wine));
      // A wine the stub knows comes back with its place and grapes, as research on a real wine would.
      if (known) {
        const { appellation, region, country, grapes } = known.label;
        const { subRegion, vineyard } = known.label;
        return {
          ...copyResearch(known.research),
          details: {
            appellation,
            region,
            ...(subRegion ? { subRegion } : {}),
            country,
            ...(vineyard ? { vineyard } : {}),
            grapes: [...grapes],
          },
        };
      }

      const rule = styleRule(wine);
      const from = wine.vintage ?? referenceYear;
      return {
        readyFrom: from + rule.readyFrom,
        peak: from + rule.peak,
        drinkBy: from + rule.drinkBy,
        rung: 4,
        confidence: "low",
        reason: `Only the label to go on; a broad rule for ${rule.label}.`,
        sources: [],
        origin: null,
        // Only the label to go on, so nothing to say about the wine itself, and no price.
        profile: null,
        price: null,
      };
    },

    async recommend(cellar: CellarBottle[], occasion: Occasion): Promise<Recommendation> {
      return recommendFrom(cellar, occasion);
    },
  };
}
