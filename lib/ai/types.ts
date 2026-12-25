/**
 * The AI provider seam. Everything the app asks of an AI goes through the
 * `AiProvider` interface below; nothing outside `lib/ai/` imports an AI SDK.
 *
 * The shapes line up with the database layer (`lib/db/`): the same colours,
 * the same confidence levels, drinking windows as calendar years, and sources
 * as `{ title, url }`.
 */

export const WINE_COLOURS = ["red", "white", "rose", "orange"] as const;
export type WineColour = (typeof WINE_COLOURS)[number];

export const CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

/** Rung of the confidence ladder in docs/ROADMAP.md. 1 is the most specific evidence. */
export const RUNGS = [1, 2, 3, 4] as const;
export type Rung = (typeof RUNGS)[number];

/** Where a bottle stands against its drinking window. */
export const DRINK_STATUSES = ["hold", "ready", "peak", "drink_up", "past"] as const;
export type DrinkStatus = (typeof DRINK_STATUSES)[number];

/** A label photo, as raw bytes. */
export type LabelImage = {
  data: Uint8Array;
  /** For example "image/jpeg". */
  mediaType: string;
};

/** What identifies a wine. Unknown fields are null; `vintage: null` means non-vintage. */
export type WineDetails = {
  producer: string;
  name: string;
  vintage: number | null;
  appellation: string | null;
  region: string | null;
  /** Between the region and the appellation ("Central Coast", "Montalcino"). Left out or null when not known. */
  subRegion?: string | null;
  country: string | null;
  /** A vineyard or cru the label names ("Vigna Piaggia"). Left out or null when it names none. */
  vineyard?: string | null;
  grapes: string[];
  colour: WineColour | null;
  /** Free text: still, sparkling, fortified, sweet… */
  style: string | null;
};

/** What `readLabel` found on a label. A person confirms it before anything is saved. */
export type LabelReadResult = WineDetails;

/** A link the research drew on. */
export type ResearchSource = { title: string; url: string };

export type Coordinates = { lat: number; lng: number };

/**
 * What a researched point on the map is the location of: the producer's winery
 * or vineyards, the wine's appellation, or the wine region it comes from. A
 * point with none of these (the middle of a state or a country, say) is not
 * kept.
 */
export const ORIGIN_BASES = ["producer", "appellation", "region"] as const;
export type OriginBasis = (typeof ORIGIN_BASES)[number];

export type ResearchOrigin = Coordinates & { basis: OriginBasis };

/** What a page the research relied on is about. Pages about anything else are not sources. */
export const SOURCE_SUBJECTS = ["wine", "producer", "vintage", "region"] as const;
export type SourceSubject = (typeof SOURCE_SUBJECTS)[number];

/**
 * What research found out about the wine itself, for details the label did not
 * give. Null (or no grapes) where the research could not say. These only ever
 * fill details that are empty; see `lib/research/fill.ts`.
 */
export type ResearchDetails = {
  appellation: string | null;
  region: string | null;
  /** Between the region and the appellation. Left out or null when the research could not say. */
  subRegion?: string | null;
  country: string | null;
  /** A vineyard or cru this wine comes from, when the research found one named for it. */
  vineyard?: string | null;
  grapes: string[];
};

/**
 * One area the grapes come from, for a wine labeled with a whole state or
 * country because it blends several areas ("California", "Vin de France"):
 * "Sonoma County", with the page that says so when there is one. Never a
 * narrower appellation for the wine itself.
 */
export type GrapeSource = { area: string; source: ResearchSource | null };

/** Most areas a list of where the grapes come from holds. */
export const MAX_GRAPE_SOURCES = 5;

/**
 * A short profile of the wine, written in the app's own words from what the
 * research found: never copied from a source. Each part is null (or no foods)
 * when the research found nothing reliable to say; nothing is made up.
 */
export type WineProfile = {
  /** What style of wine it is: "A dry, full-bodied red from old-vine Nebbiolo." */
  style: string | null;
  /** What it tends to taste like. */
  taste: string | null;
  /** One line about the producer. */
  producer: string | null;
  /** Two or three foods it suits. */
  foods: string[];
};

/** Most foods a profile lists. */
export const MAX_PROFILE_FOODS = 3;

/**
 * An estimated current retail price range for one 750 ml bottle of this wine
 * and vintage, in whole US dollars, with the pages it came from. An estimate,
 * never an appraisal; checked by `priceFrom` in lib/ai/price.ts, which keeps
 * none without a source.
 */
export type PriceEstimate = {
  low: number;
  high: number;
  /** How far the listings found agree. Shown as a word with dots, like the window's. */
  confidence: Confidence;
  /** The retailer or price-listing pages the range came from. Never empty. */
  sources: ResearchSource[];
  /** The day the prices were seen, "2026-12-04", when the research said. */
  asOf: string | null;
};

export type ResearchResult = {
  // The drinking window, as calendar years. Null when the research could not say.
  readyFrom: number | null;
  peak: number | null;
  drinkBy: number | null;
  rung: Rung;
  confidence: Confidence;
  /** The one-line reason shown beside the window. */
  reason: string;
  /** Pages about the wine, its producer, its vintage or its region; never a page used only to find coordinates. */
  sources: ResearchSource[];
  /** Coordinates for the map, with what they are the location of, when the research can supply them. */
  origin: ResearchOrigin | null;
  /** The wine's place and grapes as the research found them. Left out or null when it found none. */
  details?: ResearchDetails | null;
  /** About the wine itself, in the app's own words. Left out or null when the research found nothing reliable. */
  profile?: WineProfile | null;
  /** Where the grapes come from, when the wine's place is a whole state or country. Left out or empty otherwise. */
  grapeSources?: GrapeSource[] | null;
  /** An estimated retail price range per bottle. Left out or null when the research found no reliable price. */
  price?: PriceEstimate | null;
};

/** One bottle that is in the cellar and could be opened. */
export type CellarBottle = {
  bottleId: number;
  wine: WineDetails;
  /** Null when the wine has not been researched yet. */
  status: DrinkStatus | null;
};

export type Occasion = {
  /** Free text: "Friday dinner with the neighbours". */
  description: string;
  guests?: number;
  /** Free text: "roast lamb, then cheese". */
  menu?: string;
  /** How many bottles to suggest at most. Defaults to 3. */
  maxPicks?: number;
};

export type RecommendationPick = {
  /** Always the id of a bottle that was passed in. */
  bottleId: number;
  /** A short reason for this pick. */
  reason: string;
};

export type Recommendation = { picks: RecommendationPick[] };

export interface AiProvider {
  /** Identifies the provider, for example "stub". */
  readonly name: string;
  /** Read a label photo into wine details. */
  readLabel(image: LabelImage): Promise<LabelReadResult>;
  /** Research a drinking window for one wine. */
  researchWine(wine: WineDetails): Promise<ResearchResult>;
  /** Suggest bottles from the cellar for an occasion. */
  recommend(cellar: CellarBottle[], occasion: Occasion): Promise<Recommendation>;
}

/** Extra detail a provider can attach to an error: its own code and a request id for support. */
export type AiErrorDetail = { code?: string | null; requestId?: string | null };

/** Base class for anything that goes wrong behind the seam. */
export class AiError extends Error {
  /** The provider's own error code, when it gave one. */
  readonly code: string | null;
  /** The provider's request id, when it gave one. Safe to log. */
  readonly requestId: string | null;

  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message);
    this.name = "AiError";
    this.code = detail.code ?? null;
    this.requestId = detail.requestId ?? null;
  }
}

/** The provider is not set up correctly (unknown `AI_PROVIDER`, missing key…). */
export class AiConfigurationError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiConfigurationError";
  }
}

/** The provider answered, but not with something the app can use. */
export class AiResponseError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiResponseError";
  }
}

/** The provider asked us to slow down. Callers may pause and try again later. */
export class AiRateLimitError extends AiError {
  /** How long the provider asked us to wait, when it said. */
  readonly retryAfterSeconds: number | null;

  constructor(message: string, retryAfterSeconds: number | null = null, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The provider did not answer in time. */
export class AiTimeoutError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, { ...detail, code: detail.code ?? "timeout" });
    this.name = "AiTimeoutError";
  }
}

/** The provider could not open the photo it was sent. Another photo may do. */
export class AiPhotoError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiPhotoError";
  }
}

/** True for the codes the Responses API gives for a picture it cannot open. */
export const isPhotoErrorCode = (code: string | null | undefined): boolean =>
  /^(invalid_image|image_parse|invalid_base64_image|unsupported_image|empty_image)/.test(code ?? "");

/**
 * How long one label read may take. Shorter than research: somebody is
 * standing at the cabinet, and a phone's browser gives up on a request that
 * has been silent for about a minute.
 */
export const LABEL_TIMEOUT_MS = 45_000;

/** The person has to sign in (again) with ChatGPT on the host before AI can be used. */
export class AiSignInRequiredError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiSignInRequiredError";
  }
}

/**
 * The plan's usage limit is spent. Pause and show why; this is not a retry.
 * There is no reset time to show: the provider does not give one.
 */
export class AiUsageLimitError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiUsageLimitError";
  }
}

/** The provider is temporarily unavailable. Credentials are kept; try again later. */
export class AiUnavailableError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiUnavailableError";
  }
}

/** The account or the grant does not allow this. Retrying or signing in again will not help. */
export class AiNotPermittedError extends AiError {
  constructor(message: string, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiNotPermittedError";
  }
}

/** The provider refused part of the request (an image, web search…). `param` names the part. */
export class AiUnsupportedError extends AiError {
  readonly param: string | null;

  constructor(message: string, param: string | null = null, detail: AiErrorDetail = {}) {
    super(message, detail);
    this.name = "AiUnsupportedError";
    this.param = param;
  }
}
