import type { Confidence, GrapeSource, PriceEstimate, ResearchSource, Rung, WineDetails, WineProfile } from "@/lib/ai/types";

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
  /** "About this wine", in the app's own words; left out where research would have found nothing reliable. */
  profile?: WineProfile;
  /** Titles of the sources; the links are made up from them. */
  sources?: readonly string[];
  /** For a wine labeled with a whole state: the areas its grapes come from, each with the title of a source. */
  grapeSources?: readonly { area: string; source: string }[];
  /** A drink-by year the household set by hand, in years from this year. */
  ownDrinkBy?: number;
  /** An estimated retail price per bottle, in whole dollars, with its confidence; left out where research would have found none. */
  price?: readonly [number, number, Confidence];
  /** What was paid for each bottle in the cellar, in dollars; left out where nobody noted it. */
  paid?: number;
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
    price: [60, 85, "high"],
    paid: 48,
    reason: "The producer's note for this vintage gives a long window.",
    profile: {
      style: "A Vintage Port: a sweet, fortified red from a single fine year, made to age for decades.",
      taste: "Blackberry, plum and violet when young, moving toward dried fruit, spice and nuts with time.",
      producer: "An old quinta on terraced slopes above the Douro river.",
      foods: ["Stilton", "Dark chocolate", "Walnuts"],
    },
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
    price: [30, 42, "medium"],
    paid: 25,
    reason: "Notes on the two vintages either side say it is near the end of its window.",
    profile: {
      style: "A Rioja Gran Reserva: a mellow red from Tempranillo, aged for years in oak and bottle before release.",
      taste: "Dried cherry, tobacco and vanilla, soft tannins and a long, savory finish.",
      producer: "A traditional bodega that holds its best wines back until they are ready to drink.",
      foods: ["Roast lamb", "Jamón", "Aged Manchego"],
    },
    sources: ["Tasting notes, Gran Reserva, neighboring vintages"],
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
    price: [45, 60, "medium"],
    reason: "The winery's notes on the vintages before and after put the peak about now.",
    profile: {
      style: "A Napa Valley Cabernet Sauvignon from old vines: full-bodied and built to age.",
      taste: "Blackcurrant, cedar and cocoa, with ripe, firm tannins.",
      producer: "A family vineyard whose oldest block of vines is behind this bottling.",
      foods: ["Grilled steak", "Braised short ribs"],
    },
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
      vineyard: "Les Hauts Murs",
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
    price: [70, 95, "medium"],
    paid: 62,
    reason: "Two published notes on this vintage agree on the window.",
    profile: {
      style: "A red Burgundy from Pinot Noir: graceful, perfumed and lighter in body than it is in flavor.",
      taste: "Red cherry, raspberry and rose, with silky tannins and earthy notes as it ages.",
      producer: "A small domaine with vines on the upper slopes of the village.",
      foods: ["Roast chicken", "Duck breast", "Mushrooms"],
    },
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
    price: [22, 30, "high"],
    paid: 19.5,
    reason: "Based on notes for the same wine from the two vintages before.",
    profile: {
      style: "A Chianti Classico Riserva: a medium-bodied Sangiovese aged longer before release.",
      taste: "Sour cherry, dried herbs and leather, with bright acidity and firm tannins.",
      producer: "A hillside farm in the heart of the Chianti Classico zone.",
      foods: ["Bistecca", "Tomato-based pasta", "Pecorino"],
    },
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
    price: [50, 68, "medium"],
    reason: "A published review of this vintage says to wait, then gives a long window.",
    profile: {
      style: "A Barolo: a powerful, tannic red from Nebbiolo that needs time.",
      taste: "Rose, tar and red cherry, with high acidity and grippy tannins that soften with age.",
      producer: "A small cascina farming a single hillside near the village.",
      foods: ["Braised beef", "Truffle dishes", "Aged cheeses"],
    },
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
    price: [38, 50, "low"],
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
    price: [20, 28, "medium"],
    paid: 18,
    reason: "The estate's note for this vintage gives the window.",
    profile: {
      style: "A Mosel Riesling Kabinett: light, lightly sweet and low in alcohol.",
      taste: "Green apple, lime and white peach, with racy acidity and a slate edge.",
      producer: "A family estate on the steep slate slopes of the Mosel.",
      foods: ["Spicy noodles", "Smoked fish", "Pork schnitzel"],
    },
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
    price: [40, 55, "medium"],
    paid: 35,
    reason: "Published notes on this vintage say it needs several more years.",
    profile: {
      style: "A Pauillac: a structured left-bank Bordeaux, mostly Cabernet Sauvignon, made for the cellar.",
      taste: "Blackcurrant, pencil shavings and cedar, with firm tannins that need a decade to soften.",
      producer: "An estate on the gravel rises between the river and the forest.",
      foods: ["Roast lamb", "Ribeye", "Hard cheeses"],
    },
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
    price: [45, 58, "medium"],
    reason: "Non-vintage: based on how earlier releases of this cuvée aged.",
    profile: {
      style: "A Blanc de Blancs Champagne: a dry sparkling wine made from Chardonnay alone.",
      taste: "Lemon, chalk and fresh bread, with fine bubbles and a crisp finish.",
      producer: "A small house buying grapes from growers on the Côte des Blancs.",
      foods: ["Oysters", "Fried chicken", "Parmesan"],
    },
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
    price: [35, 48, "low"],
    reason: "Based on the valley's Pinot Noir in this vintage; better with another year.",
    sources: ["Vintage report, Willamette Valley"],
  },
  {
    wine: {
      producer: "Greywether Cellars",
      name: "Coastal Chardonnay",
      appellation: "California",
      region: null,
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
    price: [28, 36, "medium"],
    reason: "Based on cool-coast Chardonnay from this vintage.",
    sources: ["Winery page, Coastal Chardonnay"],
    grapeSources: [
      { area: "Sonoma Coast", source: "Winery page, Coastal Chardonnay" },
      { area: "Monterey", source: "Winery page, Coastal Chardonnay" },
    ],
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
    profile: {
      style: "A Marlborough Sauvignon Blanc: dry, zesty and best young.",
      taste: "Typically passion fruit, lime and cut grass, with sharp acidity.",
      producer: null,
      foods: ["Goat cheese", "Grilled fish", "Asparagus"],
    },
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
    profile: WineProfile | null;
    grapeSources: GrapeSource[];
    price: PriceEstimate | null;
  };
  /** What was paid for each bottle in the cellar, in cents; null when not noted. */
  paidCents: number | null;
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
      profile: sample.profile ? { ...sample.profile, foods: [...sample.profile.foods] } : null,
      grapeSources: (sample.grapeSources ?? []).map(({ area, source }) => ({
        area,
        source: { title: source, url: `https://example.com/cloud-wine-demo/${slug(sample.wine.producer)}/${slug(source)}` },
      })),
      price: sample.price
        ? {
            low: sample.price[0],
            high: sample.price[1],
            confidence: sample.price[2],
            asOf: null,
            sources: [1, 2].map((n) => ({
              title: `Sample shop listing ${n}`,
              url: `https://example.com/cloud-wine-demo/${slug(sample.wine.producer)}/price-listing-${n}`,
            })),
          }
        : null,
    },
    paidCents: sample.paid === undefined ? null : Math.round(sample.paid * 100),
    ownDrinkBy: sample.ownDrinkBy === undefined ? null : year + sample.ownDrinkBy,
  }));
}
