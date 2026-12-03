import type { Confidence, ResearchSource, Rung, WineDetails } from "@/lib/ai/types";

/**
 * The sample cellar for `npm run demo`.
 *
 * Everything here is original sample data. The producers and cuvées are
 * invented; only the places and grapes are real. Reasons and notes are written
 * for this project and the sources point at example.com, so nothing is quoted
 * or copied from a critic or any other publication.
 *
 * Nothing here is a fixed year or day. Vintages and drinking windows are
 * counted in years from "this year", and bottles were added or drunk so many
 * days ago, so the demo shows the same spread of Hold, Ready, Peak, Drink up
 * and Past whenever it is started. `demoCellar(today)` turns it into dates.
 */
type Sample = {
  wine: Omit<WineDetails, "vintage">;
  /** This year minus the vintage; null for a non-vintage wine. */
  age: number | null;
  /** Bottles in the cellar. */
  bottles: number;
  /** How many days ago the wine (and all its bottles) went into the cellar. */
  addedDaysAgo: number;
  /** The drinking window, in years from this year: [ready from, peak, drink by]. */
  window: readonly [number, number, number];
  rung: Rung;
  confidence: Confidence;
  reason: string;
  /** Titles of the sources; the links are made up from them. */
  sources?: readonly string[];
  /** A drink-by year the household set by hand, in years from this year. */
  ownDrinkBy?: number;
  /** Bottles already drunk, on top of the ones in the cellar. */
  drunk?: readonly { daysAgo: number; rating: number | null; note: string | null }[];
};

const SAMPLES: readonly Sample[] = [
  {
    wine: {
      producer: "Quinta da Ribeira Velha",
      name: "Vintage Port",
      appellation: "Porto",
      region: "Douro",
      country: "Portugal",
      grapes: ["Touriga Nacional", "Touriga Franca"],
      colour: "red",
      style: "fortified",
    },
    age: 15,
    bottles: 1,
    addedDaysAgo: 900,
    window: [-3, 10, 30],
    rung: 1,
    confidence: "high",
    reason: "The producer's note for this vintage gives a long window.",
    sources: ["Producer note, Vintage Port"],
  },
  {
    wine: {
      producer: "Bodegas Sierra Clara",
      name: "Gran Reserva",
      appellation: "Rioja",
      region: "Rioja",
      country: "Spain",
      grapes: ["Tempranillo", "Graciano"],
      colour: "red",
      style: "still",
    },
    age: 14,
    bottles: 2,
    addedDaysAgo: 760,
    window: [-8, -3, 1],
    rung: 2,
    confidence: "medium",
    reason: "Notes on the two vintages either side say it is near the end of its window.",
    sources: ["Tasting notes, Gran Reserva, neighbouring vintages"],
  },
  {
    wine: {
      producer: "Three Lanterns Vineyard",
      name: "Old Block Cabernet Sauvignon",
      appellation: "Napa Valley",
      region: "California",
      country: "United States",
      grapes: ["Cabernet Sauvignon"],
      colour: "red",
      style: "still",
    },
    age: 9,
    bottles: 2,
    addedDaysAgo: 700,
    window: [-3, 0, 7],
    rung: 2,
    confidence: "medium",
    reason: "The winery's notes on the vintages before and after put the peak about now.",
    sources: ["Winery notes, Old Block Cabernet Sauvignon"],
    drunk: [{ daysAgo: 12, rating: 5, note: "Opened for the anniversary. Dark fruit, very smooth." }],
  },
  {
    wine: {
      producer: "Tin Shed Lane",
      name: "Dry Riesling",
      appellation: "Clare Valley",
      region: "South Australia",
      country: "Australia",
      grapes: ["Riesling"],
      colour: "white",
      style: "still",
    },
    age: 6,
    bottles: 0,
    addedDaysAgo: 640,
    window: [-5, -3, -1],
    rung: 4,
    confidence: "low",
    reason: "Only the label to go on; a broad rule for a dry white.",
    drunk: [{ daysAgo: 140, rating: 2, note: "Flat. We should have opened it sooner." }],
  },
  {
    wine: {
      producer: "Domaine Aubertin-Roche",
      name: "Les Hauts Murs",
      appellation: "Chambolle-Musigny",
      region: "Burgundy",
      country: "France",
      grapes: ["Pinot Noir"],
      colour: "red",
      style: "still",
    },
    age: 8,
    bottles: 2,
    addedDaysAgo: 610,
    window: [-2, 2, 8],
    rung: 1,
    confidence: "high",
    reason: "Two published notes on this vintage agree on the window.",
    sources: ["Review, Les Hauts Murs", "Vintage report, Côte de Nuits"],
  },
  {
    wine: {
      producer: "Fattoria Colle Ventoso",
      name: "Chianti Classico Riserva",
      appellation: "Chianti Classico",
      region: "Tuscany",
      country: "Italy",
      grapes: ["Sangiovese"],
      colour: "red",
      style: "still",
    },
    age: 7,
    bottles: 2,
    addedDaysAgo: 540,
    window: [-3, 2, 7],
    rung: 2,
    confidence: "medium",
    reason: "Based on notes for the same wine from the two vintages before.",
    sources: ["Tasting notes, Chianti Classico Riserva, earlier vintages"],
    ownDrinkBy: 5,
  },
  {
    wine: {
      producer: "Cascina Corvo Bianco",
      name: "Bricco Sereno",
      appellation: "Barolo",
      region: "Piedmont",
      country: "Italy",
      grapes: ["Nebbiolo"],
      colour: "red",
      style: "still",
    },
    age: 6,
    bottles: 3,
    addedDaysAgo: 480,
    window: [3, 8, 18],
    rung: 1,
    confidence: "high",
    reason: "A published review of this vintage says to wait, then gives a long window.",
    sources: ["Review, Bricco Sereno", "Vintage report, Barolo"],
  },
  {
    wine: {
      producer: "Viña Altamira Sur",
      name: "Carmenère Reserva",
      appellation: "Colchagua Valley",
      region: "Central Valley",
      country: "Chile",
      grapes: ["Carmenère"],
      colour: "red",
      style: "still",
    },
    age: 6,
    bottles: 1,
    addedDaysAgo: 430,
    window: [-4, -2, 1],
    rung: 4,
    confidence: "low",
    reason: "Only the label to go on; a broad rule for a red.",
  },
  {
    wine: {
      producer: "Podere Poggio Lungo",
      name: "Rosso di Montalcino",
      appellation: "Rosso di Montalcino",
      region: "Tuscany",
      country: "Italy",
      grapes: ["Sangiovese"],
      colour: "red",
      style: "still",
    },
    age: 5,
    bottles: 0,
    addedDaysAgo: 400,
    window: [-3, -1, 2],
    rung: 3,
    confidence: "medium",
    reason: "Based on how the appellation's wines from this vintage are drinking.",
    sources: ["Vintage report, Montalcino"],
    drunk: [{ daysAgo: 20, rating: 4, note: "Pizza night. Bright cherry, gone in an hour." }],
  },
  {
    wine: {
      producer: "Weingut Rebstein-Kohl",
      name: "Schieferberg Riesling Kabinett",
      appellation: "Mosel",
      region: "Mosel",
      country: "Germany",
      grapes: ["Riesling"],
      colour: "white",
      style: "still",
    },
    age: 5,
    bottles: 2,
    addedDaysAgo: 365,
    window: [-4, 1, 9],
    rung: 1,
    confidence: "high",
    reason: "The estate's note for this vintage gives the window.",
    sources: ["Estate note, Schieferberg Kabinett"],
  },
  {
    wine: {
      producer: "Magpie Gully",
      name: "Old Vine Grenache",
      appellation: "McLaren Vale",
      region: "South Australia",
      country: "Australia",
      grapes: ["Grenache"],
      colour: "red",
      style: "still",
    },
    age: 5,
    bottles: 2,
    addedDaysAgo: 320,
    window: [-3, 3, 7],
    rung: 3,
    confidence: "medium",
    reason: "Based on old-vine Grenache from the region in this vintage.",
    sources: ["Vintage report, McLaren Vale"],
  },
  {
    wine: {
      producer: "Château Moulin de Verzac",
      name: "Château Moulin de Verzac",
      appellation: "Pauillac",
      region: "Bordeaux",
      country: "France",
      grapes: ["Cabernet Sauvignon", "Merlot"],
      colour: "red",
      style: "still",
    },
    age: 4,
    bottles: 2,
    addedDaysAgo: 270,
    window: [4, 10, 22],
    rung: 1,
    confidence: "high",
    reason: "Published notes on this vintage say it needs several more years.",
    sources: ["Review, Château Moulin de Verzac", "Vintage report, Médoc"],
  },
  {
    wine: {
      producer: "Domaine de la Roche Grise",
      name: "Sec",
      appellation: "Vouvray",
      region: "Loire Valley",
      country: "France",
      grapes: ["Chenin Blanc"],
      colour: "white",
      style: "still",
    },
    age: 4,
    bottles: 1,
    addedDaysAgo: 230,
    window: [-3, -2, 0],
    rung: 3,
    confidence: "medium",
    reason: "Based on dry Vouvray from this vintage; this is the last year of its window.",
    sources: ["Vintage report, Vouvray"],
  },
  {
    wine: {
      producer: "Maison Delorme-Vasseur",
      name: "Blanc de Blancs Brut",
      appellation: "Champagne",
      region: "Champagne",
      country: "France",
      grapes: ["Chardonnay"],
      colour: "white",
      style: "sparkling",
    },
    age: null,
    bottles: 2,
    addedDaysAgo: 200,
    window: [-1, 1, 4],
    rung: 2,
    confidence: "medium",
    reason: "Non-vintage: based on how earlier releases of this cuvée aged.",
    sources: ["House note, Blanc de Blancs Brut"],
    drunk: [{ daysAgo: 45, rating: null, note: null }],
  },
  {
    wine: {
      producer: "Mas des Cigales Bleues",
      name: "Rosé",
      appellation: "Côtes de Provence",
      region: "Provence",
      country: "France",
      grapes: ["Grenache", "Cinsault"],
      colour: "rose",
      style: "still",
    },
    age: 3,
    bottles: 1,
    addedDaysAgo: 170,
    window: [-3, -2, -1],
    rung: 4,
    confidence: "low",
    reason: "Only the label to go on; a broad rule for a rosé.",
    drunk: [{ daysAgo: 75, rating: 3, note: "Pleasant, a little tired." }],
  },
  {
    wine: {
      producer: "Elkhorn Bench",
      name: "Pinot Noir",
      appellation: "Willamette Valley",
      region: "Oregon",
      country: "United States",
      grapes: ["Pinot Noir"],
      colour: "red",
      style: "still",
    },
    age: 3,
    bottles: 2,
    addedDaysAgo: 120,
    window: [1, 3, 8],
    rung: 3,
    confidence: "medium",
    reason: "Based on the valley's Pinot Noir in this vintage; better with another year.",
    sources: ["Vintage report, Willamette Valley"],
  },
  {
    wine: {
      producer: "Greywether Cellars",
      name: "Coastal Chardonnay",
      appellation: "Sonoma Coast",
      region: "California",
      country: "United States",
      grapes: ["Chardonnay"],
      colour: "white",
      style: "still",
    },
    age: 3,
    bottles: 2,
    addedDaysAgo: 90,
    window: [-2, 0, 3],
    rung: 3,
    confidence: "medium",
    reason: "Based on cool-coast Chardonnay from this vintage.",
    sources: ["Vintage report, Sonoma Coast"],
  },
  {
    wine: {
      producer: "Marani Okro",
      name: "Rkatsiteli Qvevri",
      appellation: "Kakheti",
      region: "Kakheti",
      country: "Georgia",
      grapes: ["Rkatsiteli"],
      colour: "orange",
      style: "still",
    },
    age: 4,
    bottles: 1,
    addedDaysAgo: 60,
    window: [-2, 0, 3],
    rung: 4,
    confidence: "low",
    reason: "Only the label to go on; a broad rule for an orange wine.",
  },
  {
    wine: {
      producer: "Kōwhai Bend",
      name: "Sauvignon Blanc",
      appellation: "Marlborough",
      region: "Marlborough",
      country: "New Zealand",
      grapes: ["Sauvignon Blanc"],
      colour: "white",
      style: "still",
    },
    age: 2,
    bottles: 2,
    addedDaysAgo: 40,
    window: [-2, -1, 1],
    rung: 3,
    confidence: "medium",
    reason: "Based on the region's Sauvignon Blanc, which is best young.",
    sources: ["Vintage report, Marlborough"],
    drunk: [{ daysAgo: 30, rating: 4, note: "Fresh and bright with the fish." }],
  },
];

/** One wine of the sample cellar, with real dates. */
export type DemoWine = {
  wine: WineDetails;
  /** When the wine and all its bottles went into the cellar. */
  addedAt: Date;
  /** Bottles still in the cellar. */
  bottlesInCellar: number;
  /** Bottles already drunk. */
  drunk: { consumedAt: Date; rating: number | null; note: string | null }[];
  research: {
    readyFrom: number;
    peak: number;
    drinkBy: number;
    rung: Rung;
    confidence: Confidence;
    reason: string;
    sources: ResearchSource[];
  };
  /** A drink-by year set by hand, when the household set one. */
  ownDrinkBy: number | null;
};

const slug = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Midday, so many days before `today`, where the app runs. */
function daysBefore(today: Date, days: number): Date {
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - days, 12);
}

/**
 * The sample cellar as it stands on `today`: 19 wines, 30 bottles in the
 * cellar and 6 already drunk. The same day always gives the same cellar.
 */
export function demoCellar(today: Date): DemoWine[] {
  const year = today.getFullYear();
  return SAMPLES.map((sample) => ({
    wine: {
      ...sample.wine,
      grapes: [...sample.wine.grapes],
      vintage: sample.age === null ? null : year - sample.age,
    },
    addedAt: daysBefore(today, sample.addedDaysAgo),
    bottlesInCellar: sample.bottles,
    drunk: (sample.drunk ?? []).map((bottle) => ({
      consumedAt: daysBefore(today, bottle.daysAgo),
      rating: bottle.rating,
      note: bottle.note,
    })),
    research: {
      readyFrom: year + sample.window[0],
      peak: year + sample.window[1],
      drinkBy: year + sample.window[2],
      rung: sample.rung,
      confidence: sample.confidence,
      reason: sample.reason,
      sources: (sample.sources ?? []).map((title) => ({
        title,
        url: `https://example.com/cloud-wine-demo/${slug(sample.wine.producer)}/${slug(title)}`,
      })),
    },
    ownDrinkBy: sample.ownDrinkBy === undefined ? null : year + sample.ownDrinkBy,
  }));
}
