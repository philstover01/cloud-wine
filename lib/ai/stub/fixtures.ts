import type { ResearchResult, WineDetails } from "../types";

/**
 * Sample wines for the stub provider.
 *
 * Everything here is original sample data. The producers and cuvées are
 * invented; only the places and grapes are real. Reasons are written for this
 * project and the sources point at example.com, so nothing is quoted or copied
 * from a critic or any other publication. Profiles ("About this wine") are
 * written in the app's own words; rung 4 wines have none, since the label is
 * all there is to go on, and rung 3 wines say nothing about their (unknown)
 * producer. Prices are invented sample ranges with example.com listings; some
 * wines have none, as when research finds no reliable price.
 */
export type StubFixture = {
  /** Stable identifier, used by `stubLabelImage`. */
  id: string;
  label: WineDetails;
  research: ResearchResult;
  /**
   * What the pages in `research.sources` say, as sample text written for this
   * project (no real page is quoted). Tests check that the profile is never a
   * copy of it.
   */
  sourceText?: readonly string[];
};

function source(title: string, slug: string) {
  return { title, url: `https://example.com/cloud-wine-stub/${slug}` };
}

export const STUB_FIXTURES: readonly StubFixture[] = [
  // Rung 1: a published window for this exact wine and vintage.
  {
    id: "trois-merles-gevrey-2019",
    sourceText: [
      "The 2019 Clos du Verger was picked in mid-September from vines planted in 1962. Our tasting team notes wild strawberry, crushed violet and a savory, iron-tinged finish; the wine should open from 2026 and drink well into the mid 2030s. The estate has been run by the same family for four generations and farms seven parcels in the commune.",
    ],
    label: {
      producer: "Domaine des Trois Merles",
      name: "Clos du Verger",
      vintage: 2019,
      appellation: "Gevrey-Chambertin",
      region: "Burgundy",
      country: "France",
      grapes: ["Pinot Noir"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2026,
      peak: 2030,
      drinkBy: 2036,
      rung: 1,
      confidence: "high",
      reason: "The producer's own note for the 2019 gives this window.",
      sources: [source("Producer note, Clos du Verger 2019", "trois-merles-2019")],
      origin: { lat: 47.23, lng: 4.97, basis: "appellation" },
      price: { low: 85, high: 120, confidence: "high", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/trois-merles-2019-1"), source("Sample shop listing 2", "price/trois-merles-2019-2")] },
      profile: {
        style: "A red Burgundy from Pinot Noir, firm when young and made to keep for a decade or more.",
        taste: "Expect red cherry and raspberry at first, turning toward earth and forest floor with age.",
        producer: "A small family domaine working a handful of plots around the village of Gevrey.",
        foods: ["Roast duck", "Beef bourguignon", "Aged Comté"],
      },
    },
  },
  {
    id: "vennaro-barolo-2016",
    sourceText: [
      "Rocche Alte 2016 is a monumental wine of perfumed roses and dark cherries, gripped by powerful tannins that demand patience. A great vintage across the Langhe, with a cool, even season and a late harvest that produced wines of real structure.",
    ],
    label: {
      producer: "Castello Vennaro",
      name: "Rocche Alte",
      vintage: 2016,
      appellation: "Barolo",
      region: "Piedmont",
      subRegion: "Langhe",
      vineyard: "Cannubi",
      country: "Italy",
      grapes: ["Nebbiolo"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2026,
      peak: 2032,
      drinkBy: 2041,
      rung: 1,
      confidence: "high",
      reason: "Two published reviews of the 2016 agree on a long window.",
      sources: [
        source("Review, Rocche Alte 2016", "vennaro-2016-review"),
        source("Vintage report, Barolo 2016", "barolo-2016"),
      ],
      origin: { lat: 44.61, lng: 7.94, basis: "appellation" },
      price: { low: 95, high: 140, confidence: "medium", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/vennaro-2016-1"), source("Sample shop listing 2", "price/vennaro-2016-2")] },
      profile: {
        style: "A Barolo: a full-bodied, high-acid, tannic red from Nebbiolo that needs years in bottle.",
        taste: "Rose petal, sour cherry and tar, with tannins that soften slowly into something silky.",
        producer: "An old estate on the slopes above the village of Barolo, known for long-lived wines.",
        foods: ["Braised beef", "Truffle risotto", "Hard aged cheeses"],
      },
    },
  },
  {
    id: "halloran-cabernet-2018",
    sourceText: [
      "Tech sheet. Estate Cabernet Sauvignon 2018. Harvest: October 2 to 19. Aged 20 months in French oak, 60 percent new. Tasting notes: cassis, black plum, cigar box and dark chocolate. Drinking window: 2025 to 2038.",
    ],
    label: {
      producer: "Halloran Ridge",
      name: "Estate Cabernet Sauvignon",
      vintage: 2018,
      appellation: "Napa Valley",
      region: "California",
      country: "United States",
      grapes: ["Cabernet Sauvignon"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2025,
      peak: 2030,
      drinkBy: 2038,
      rung: 1,
      confidence: "high",
      reason: "The winery's tech sheet for the 2018 states this window.",
      sources: [source("Tech sheet, Estate Cabernet 2018", "halloran-2018")],
      origin: { lat: 38.5, lng: -122.32, basis: "appellation" },
      price: { low: 70, high: 95, confidence: "high", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/halloran-2018-1"), source("Sample shop listing 2", "price/halloran-2018-2")] },
      profile: {
        style: "A Napa Valley Cabernet Sauvignon: ripe, full-bodied and built to age.",
        taste: "Blackcurrant and plum with cedar and cocoa from the oak, and firm but rounded tannins.",
        producer: "A family winery on a hillside estate on the east side of the valley.",
        foods: ["Grilled ribeye", "Lamb chops", "Mushroom dishes"],
      },
    },
  },
  {
    id: "lindenhof-riesling-2021",
    sourceText: [
      "Sonnenhang Spätlese 2021: racy and precise, with ripe orchard fruit, a lick of residual sugar and the cool vintage's piercing acidity. The family has tended these steep slate vineyards since the 1800s.",
    ],
    label: {
      producer: "Weingut Lindenhof",
      name: "Sonnenhang Riesling Spätlese",
      vintage: 2021,
      appellation: "Mosel",
      region: "Mosel",
      country: "Germany",
      grapes: ["Riesling"],
      colour: "white",
      style: "off-dry",
    },
    research: {
      readyFrom: 2024,
      peak: 2031,
      drinkBy: 2040,
      rung: 1,
      confidence: "high",
      reason: "A published review of the 2021 gives this window.",
      sources: [source("Review, Sonnenhang Spätlese 2021", "lindenhof-2021")],
      origin: { lat: 49.92, lng: 7.07, basis: "appellation" },
      price: { low: 24, high: 32, confidence: "medium", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/lindenhof-2021-1"), source("Sample shop listing 2", "price/lindenhof-2021-2")] },
      profile: {
        style: "An off-dry Mosel Riesling of Spätlese ripeness, light in alcohol and long-lived.",
        taste: "Green apple, peach and lime, a touch of sweetness balanced by bright acidity, and a stony edge.",
        producer: "A family estate farming steep slate slopes in the middle Mosel.",
        foods: ["Spicy Thai dishes", "Smoked trout", "Pork with apples"],
      },
    },
  },

  // Rung 2: the same wine in other vintages, adjusted for the vintage.
  {
    id: "bellerive-saint-julien-2020",
    sourceText: [
      "The 2016 Bellerive-Laurent shows classic Saint-Julien cedar and cassis over fine-grained tannins, while the 2018 is riper and plusher. Both should reward a decade of cellaring.",
    ],
    label: {
      producer: "Château Bellerive-Laurent",
      name: "Château Bellerive-Laurent",
      vintage: 2020,
      appellation: "Saint-Julien",
      region: "Bordeaux",
      country: "France",
      grapes: ["Cabernet Sauvignon", "Merlot"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2028,
      peak: 2034,
      drinkBy: 2042,
      rung: 2,
      confidence: "medium",
      reason: "Based on the 2016 and 2018, moved later for a structured 2020.",
      sources: [
        source("Review, Bellerive-Laurent 2018", "bellerive-2018"),
        source("Vintage report, Bordeaux 2020", "bordeaux-2020"),
      ],
      origin: { lat: 45.16, lng: -0.74, basis: "appellation" },
      price: { low: 55, high: 80, confidence: "medium", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/bellerive-2020-1"), source("Sample shop listing 2", "price/bellerive-2020-2")] },
      profile: {
        style: "A left-bank Bordeaux red, mostly Cabernet Sauvignon with Merlot, structured for the cellar.",
        taste: "Blackcurrant and cedar with a graphite note, polished tannins and a dry finish.",
        producer: "A classed estate near the Gironde with a long record of steady, classic wines.",
        foods: ["Roast lamb", "Steak frites", "Hard cheeses"],
      },
    },
  },
  {
    id: "penalara-rioja-2017",
    sourceText: [
      "The 2015 Peñalara Reserva offers sweet red fruit wrapped in American oak, with coconut and dill on the nose. A traditional producer that releases wines only when it judges them ready.",
    ],
    label: {
      producer: "Bodegas Peñalara",
      name: "Reserva",
      vintage: 2017,
      appellation: "Rioja",
      region: "La Rioja",
      country: "Spain",
      grapes: ["Tempranillo"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2024,
      peak: 2028,
      drinkBy: 2033,
      rung: 2,
      confidence: "medium",
      reason: "Based on the 2015 Reserva, shortened for a frost-hit 2017.",
      sources: [source("Review, Peñalara Reserva 2015", "penalara-2015")],
      origin: { lat: 42.47, lng: -2.45, basis: "appellation" },
      price: { low: 28, high: 38, confidence: "low", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/penalara-2017-1")] },
      profile: {
        style: "A Rioja Reserva: a medium-bodied red from Tempranillo, aged in oak before release.",
        taste: "Dried cherry and strawberry with vanilla, dill and leather from the barrels.",
        producer: "A traditional bodega in Rioja Alta that ages its reds for years before selling them.",
        foods: ["Roast lamb", "Chorizo", "Manchego"],
      },
    },
  },
  {
    id: "tidewater-pinot-2021",
    sourceText: [
      "Fog Line 2019 is all wild berries and sea spray, with a lifted, spicy finish. Planted on sandy soils just a few miles from the Pacific, these vines ripen slowly under the morning fog.",
    ],
    label: {
      producer: "Tidewater Cellars",
      name: "Fog Line Pinot Noir",
      vintage: 2021,
      appellation: "Sta. Rita Hills",
      region: "California",
      subRegion: "Santa Ynez Valley",
      country: "United States",
      grapes: ["Pinot Noir"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2024,
      peak: 2027,
      drinkBy: 2031,
      rung: 2,
      confidence: "medium",
      reason: "Based on the 2019 Fog Line; 2021 was a cool, even year.",
      sources: [source("Review, Fog Line 2019", "tidewater-2019")],
      origin: { lat: 34.65, lng: -120.25, basis: "appellation" },
      profile: {
        style: "A cool-climate California Pinot Noir: medium-bodied, fresh and fragrant.",
        taste: "Bright cherry and cranberry with some spice, lively acidity and fine tannins.",
        producer: "A small winery making Pinot Noir from vineyards near the coast.",
        foods: ["Salmon", "Roast chicken", "Mushroom pasta"],
      },
    },
  },
  {
    id: "aubrac-tessier-champagne-nv",
    sourceText: [
      "Earlier releases of the Brut Réserve were taut and citrusy on release, gaining brioche and hazelnut after three or four years in the cellar.",
    ],
    label: {
      producer: "Maison Aubrac-Tessier",
      name: "Brut Réserve",
      vintage: null,
      appellation: "Champagne",
      region: "Champagne",
      country: "France",
      grapes: ["Chardonnay", "Pinot Noir", "Meunier"],
      colour: "white",
      style: "sparkling",
    },
    research: {
      readyFrom: 2026,
      peak: 2027,
      drinkBy: 2030,
      rung: 2,
      confidence: "medium",
      reason: "Non-vintage: based on how earlier releases of this cuvée aged.",
      sources: [source("Review, Brut Réserve (earlier release)", "aubrac-tessier-nv")],
      origin: { lat: 49.05, lng: 3.95, basis: "appellation" },
      price: { low: 48, high: 62, confidence: "medium", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/aubrac-tessier-nv-1"), source("Sample shop listing 2", "price/aubrac-tessier-nv-2")] },
      profile: {
        style: "A non-vintage Champagne: a dry sparkling wine blended across years for a steady house style.",
        taste: "Lemon, green apple and toasted bread, with fine bubbles and a crisp finish.",
        producer: "A grower house that makes its Champagne from its own vineyards.",
        foods: ["Oysters", "Fried snacks", "Soft cheeses"],
      },
    },
  },

  // Rung 3: grape, appellation, quality tier and how the vintage went.
  {
    id: "marvao-douro-2020",
    sourceText: [
      "Douro 2020: a hot, dry summer gave low yields of concentrated, dark-fruited reds. Picking started early in August in the lower valley.",
    ],
    label: {
      producer: "Quinta do Marvão",
      name: "Tinto",
      vintage: 2020,
      appellation: "Douro",
      region: "Douro",
      country: "Portugal",
      grapes: ["Touriga Nacional", "Touriga Franca"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2024,
      peak: 2027,
      drinkBy: 2032,
      rung: 3,
      confidence: "medium",
      reason: "Nothing on this wine; typical for an estate Douro red from a warm 2020.",
      sources: [source("Vintage report, Douro 2020", "douro-2020")],
      origin: { lat: 41.16, lng: -7.55, basis: "appellation" },
      price: { low: 18, high: 25, confidence: "low", asOf: "2026-11-20", sources: [source("Sample shop listing 1", "price/marvao-2020-1")] },
      profile: {
        style: "A dry red from the Douro, made from the same native grapes as Port.",
        taste: "Usually dark fruit and some floral lift, ripe and fairly full, with firm tannins.",
        producer: null,
        foods: ["Grilled meats", "Roast pork", "Stews"],
      },
    },
  },
  {
    id: "kestrel-flat-shiraz-2019",
    sourceText: [
      "Barossa 2019: a dry year with small crops. Reds are dense and ripe, with dark fruit and good tannin; the best will keep for ten years or more.",
    ],
    label: {
      producer: "Kestrel Flat",
      name: "Shiraz",
      vintage: 2019,
      appellation: "Barossa Valley",
      region: "South Australia",
      country: "Australia",
      grapes: ["Shiraz"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2023,
      peak: 2027,
      drinkBy: 2033,
      rung: 3,
      confidence: "low",
      reason: "Nothing on this wine; a guess from Barossa Shiraz in a dry 2019.",
      sources: [source("Vintage report, Barossa 2019", "barossa-2019")],
      origin: { lat: -34.53, lng: 138.96, basis: "appellation" },
      profile: {
        style: "A Barossa Valley Shiraz: a ripe, full-bodied red from a warm region.",
        taste: "Typically blackberry, plum and pepper, generous and soft, with sweet spice from oak.",
        producer: null,
        foods: ["Barbecue", "Beef stew", "Hard cheeses"],
      },
    },
  },
  {
    id: "coste-blanche-sancerre-2023",
    sourceText: [
      "Sancerre makes zesty, mineral Sauvignon Blanc on limestone, flint and clay. Most village wines are bottled young and meant for the first three to four years; goat cheese from nearby Chavignol is the classic match.",
    ],
    label: {
      producer: "Domaine Coste Blanche",
      name: "Sancerre",
      vintage: 2023,
      appellation: "Sancerre",
      region: "Loire Valley",
      country: "France",
      grapes: ["Sauvignon Blanc"],
      colour: "white",
      style: "still",
    },
    research: {
      readyFrom: 2024,
      peak: 2025,
      drinkBy: 2028,
      rung: 3,
      confidence: "medium",
      reason: "Nothing on this wine; village Sancerre is best in its first few years.",
      sources: [source("Guide to Sancerre", "sancerre-guide")],
      origin: { lat: 47.33, lng: 2.84, basis: "appellation" },
      profile: {
        style: "A Sancerre: a dry, crisp white from Sauvignon Blanc grown in the eastern Loire.",
        taste: "Usually citrus, gooseberry and fresh herbs, with a chalky, flinty edge.",
        producer: null,
        foods: ["Goat cheese", "Grilled fish", "Green salads"],
      },
    },
  },
  {
    id: "alamos-altos-malbec-2021",
    sourceText: [
      "Mendoza 2021: a cooler season than usual produced wines with fresher acidity and moderate alcohol, especially from the high vineyards of the Uco Valley.",
    ],
    label: {
      producer: "Finca Los Álamos Altos",
      name: "Malbec",
      vintage: 2021,
      appellation: "Uco Valley",
      region: "Mendoza",
      country: "Argentina",
      grapes: ["Malbec"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2023,
      peak: 2026,
      drinkBy: 2031,
      rung: 3,
      confidence: "low",
      reason: "Nothing on this wine; a guess from high-altitude Malbec in a cool 2021.",
      sources: [source("Vintage report, Mendoza 2021", "mendoza-2021")],
      origin: { lat: -33.6, lng: -69.2, basis: "appellation" },
      profile: {
        style: "A high-altitude Mendoza Malbec: a full-bodied red with fresh acidity for its weight.",
        taste: "Typically black cherry, plum and violets, smooth and juicy.",
        producer: null,
        foods: ["Grilled steak", "Empanadas", "Lamb"],
      },
    },
  },

  // Rung 4: broad style rules from what is on the label.
  {
    id: "casa-lumera-rose-2024",
    label: {
      producer: "Casa Lumera",
      name: "Rosé",
      vintage: 2024,
      appellation: null,
      region: null,
      country: "France",
      grapes: [],
      colour: "rose",
      style: "still",
    },
    research: {
      readyFrom: 2025,
      peak: 2025,
      drinkBy: 2027,
      rung: 4,
      confidence: "low",
      reason: "Only the label to go on; most rosé is best within two years.",
      sources: [],
      origin: null,
      profile: null,
    },
  },
  {
    id: "old-ferry-road-red-2022",
    label: {
      producer: "Old Ferry Road",
      name: "Red Blend",
      vintage: 2022,
      appellation: null,
      region: "California",
      country: "United States",
      grapes: [],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2023,
      peak: 2025,
      drinkBy: 2029,
      rung: 4,
      confidence: "low",
      reason: "Only the label to go on; an everyday red blend, so drink it young.",
      sources: [],
      origin: null,
      profile: null,
    },
  },
  {
    id: "villa-serena-sparkling-nv",
    label: {
      producer: "Villa Serena",
      name: "Spumante Bianco",
      vintage: null,
      appellation: null,
      region: null,
      country: "Italy",
      grapes: [],
      colour: "white",
      style: "sparkling",
    },
    research: {
      readyFrom: 2026,
      peak: 2026,
      drinkBy: 2028,
      rung: 4,
      confidence: "low",
      reason: "Only the label to go on; simple non-vintage fizz is for drinking now.",
      sources: [],
      origin: null,
      profile: null,
    },
  },
  // Rung 3, labeled with a whole state: research says where the grapes come from instead of a narrower appellation.
  {
    id: "harbor-light-cabernet-2021",
    sourceText: [
      "Coastline Cabernet is a blend: about two thirds of the fruit is bought from growers in Sonoma County and the rest from old vineyards around Lodi, which is why the bottle simply says California.",
    ],
    label: {
      producer: "Harbor Light Cellars",
      name: "Coastline Cabernet Sauvignon",
      vintage: 2021,
      appellation: "California",
      region: null,
      country: "United States",
      grapes: ["Cabernet Sauvignon"],
      colour: "red",
      style: "still",
    },
    research: {
      readyFrom: 2024,
      peak: 2026,
      drinkBy: 2030,
      rung: 3,
      confidence: "low",
      reason: "A blended California Cabernet from a warm year; best within a decade.",
      sources: [source("Winery page, Coastline Cabernet", "harbor-light-coastline")],
      origin: null,
      grapeSources: [
        { area: "Sonoma County", source: source("Winery page, Coastline Cabernet", "harbor-light-coastline") },
        { area: "Lodi", source: source("Winery page, Coastline Cabernet", "harbor-light-coastline") },
      ],
      profile: {
        style: "An easygoing California Cabernet blended from several areas, ripe and round.",
        taste: "Dark plum and blackberry with a little cocoa and soft tannins.",
        producer: null,
        foods: ["Burgers", "Grilled sausages"],
      },
    },
  },
];
