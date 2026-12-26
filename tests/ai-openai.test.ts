// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  AiConfigurationError,
  AiError,
  AiPhotoError,
  AiRateLimitError,
  AiResponseError,
  AiTimeoutError,
  AiUnavailableError,
  availableAiProviders,
  getAiProvider,
  type CellarBottle,
  type WineDetails,
} from "@/lib/ai";
import { createOpenAiProvider } from "@/lib/ai/openai";
import { confidenceForRung } from "@/lib/ai/openai/mapping";

// Every request in this file goes to a mock. Nothing reaches the network, and
// the key is a made-up placeholder.
const KEY = "test-key-not-real";
const NOW = () => new Date(2026, 5, 15);

const wine: WineDetails = {
  producer: "Castello Vennaro",
  name: "Rocche Alte",
  vintage: 2016,
  appellation: "Barolo",
  region: "Piedmont",
  country: "Italy",
  grapes: ["Nebbiolo"],
  colour: "red",
  style: "still",
};

type Part = Record<string, unknown>;

/** A Responses API reply whose message carries the given text. */
function reply(text: string, extra: { annotations?: Part[]; before?: Part[] } = {}) {
  return {
    id: "resp_test",
    status: "completed",
    error: null,
    output: [
      ...(extra.before ?? []),
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text, annotations: extra.annotations ?? [] }],
      },
    ],
  };
}

function json(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });
}

function setup(respond: () => Response | Promise<Response>, env: Record<string, string> = {}) {
  const fetchMock = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => respond());
  const ai = createOpenAiProvider({
    env: { OPENAI_API_KEY: KEY, ...env },
    fetch: fetchMock as unknown as typeof fetch,
    now: NOW,
  });
  const sent = (call = 0) => {
    const [url, init] = fetchMock.mock.calls[call];
    return {
      url: String(url),
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body)),
    };
  };
  return { ai, fetchMock, sent };
}

const research = (overrides: Record<string, unknown> = {}) => ({
  readyFrom: 2026,
  peak: 2032,
  drinkBy: 2040,
  rung: 2,
  confidence: "medium",
  reason: "Other vintages of this wine drink from ten years on, and 2016 was a strong year.",
  sources: [{ title: "Sample vintage report", url: "https://example.com/vintages/2016", about: "vintage" }],
  origin: { lat: 44.61, lng: 7.94, basis: "appellation" },
  ...overrides,
});

const label = (overrides: Record<string, unknown> = {}) => ({
  producer: " Castello  Vennaro ",
  name: "Rocche Alte",
  vintage: 2016,
  appellation: "Barolo",
  region: "Piedmont",
  country: "Italy",
  grapes: ["Nebbiolo", "Nebbiolo", " "],
  colour: "Red",
  style: "still",
  ...overrides,
});

const photo = { data: new Uint8Array([1, 2, 3, 250]), mediaType: "image/jpeg" };

describe("selecting the OpenAI provider", () => {
  it("is chosen with AI_PROVIDER=openai", () => {
    expect(availableAiProviders()).toContain("openai");
    expect(getAiProvider({ AI_PROVIDER: "openai", OPENAI_API_KEY: KEY }).name).toBe("openai");
    expect(getAiProvider({}).name).toBe("stub");
  });

  it("gives a clear configuration error when the key is missing, without crashing or calling out", async () => {
    const fetchMock = vi.fn();
    // Selecting the provider does not throw: the app can still start.
    expect(getAiProvider({ AI_PROVIDER: "openai" }).name).toBe("openai");

    for (const env of [{}, { OPENAI_API_KEY: "   " }]) {
      const ai = createOpenAiProvider({ env, fetch: fetchMock as unknown as typeof fetch });
      await expect(ai.researchWine(wine)).rejects.toThrow(AiConfigurationError);
      await expect(ai.researchWine(wine)).rejects.toThrow(/OPENAI_API_KEY is not set/);
      await expect(ai.readLabel(photo)).rejects.toThrow(AiConfigurationError);
      await expect(ai.recommend([{ bottleId: 1, wine, status: "peak" }], { description: "Dinner" })).rejects.toThrow(
        AiConfigurationError,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the request", () => {
  it("posts to the Responses API with the key as a bearer token", async () => {
    const { ai, sent } = setup(() => json(reply(JSON.stringify(research()))));
    await ai.researchWine(wine);
    const { url, headers, body } = sent();
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
    expect(headers["content-type"]).toBe("application/json");
    expect(body.model).toBe("gpt-5");
    expect(body.store).toBe(false);
    expect(JSON.stringify(body)).not.toContain(KEY);
  });

  it("honours OPENAI_MODEL and OPENAI_BASE_URL", async () => {
    const { ai, sent } = setup(() => json(reply(JSON.stringify(research()))), {
      OPENAI_MODEL: "some-other-model",
      OPENAI_BASE_URL: "http://localhost:9999/v1/",
    });
    await ai.researchWine(wine);
    expect(sent().url).toBe("http://localhost:9999/v1/responses");
    expect(sent().body.model).toBe("some-other-model");
  });

  it("asks for strict JSON on every operation", async () => {
    const { ai, sent } = setup(() => json(reply(JSON.stringify({ ...label(), ...research(), picks: [] }))));
    await ai.readLabel(photo);
    await ai.researchWine(wine);
    await ai.recommend([{ bottleId: 1, wine, status: "peak" }], { description: "Dinner" });

    const names = [0, 1, 2].map((call) => {
      const { format } = sent(call).body.text;
      expect(format.type).toBe("json_schema");
      expect(format.strict).toBe(true);
      // Strict mode: every property required, nothing extra allowed.
      expect(format.schema.additionalProperties).toBe(false);
      expect(format.schema.required).toEqual(Object.keys(format.schema.properties));
      return format.name;
    });
    expect(names).toEqual(["label_read", "wine_research", "recommendation"]);
  });

  it("sends the label photo as an image input, and no web search", async () => {
    const { ai, sent } = setup(() => json(reply(JSON.stringify(label()))));
    await ai.readLabel({ data: photo.data, mediaType: "IMAGE/JPEG" });
    const { body } = sent();
    const [text, image] = body.input[0].content;
    expect(body.input[0].role).toBe("user");
    expect(text.type).toBe("input_text");
    expect(image.type).toBe("input_image");
    expect(image.image_url).toBe(`data:image/jpeg;base64,${Buffer.from(photo.data).toString("base64")}`);
    expect(body.tools).toBeUndefined();
    expect(body.instructions).toMatch(/never guess a year/);
  });

  it("researches with web search and a prompt that requires the confidence ladder", async () => {
    const { ai, sent } = setup(() => json(reply(JSON.stringify(research()))));
    await ai.researchWine(wine);
    const { body } = sent();
    expect(body.tools).toEqual([{ type: "web_search" }]);
    // The four rungs of docs/ROADMAP.md, in order.
    expect(body.instructions).toMatch(
      /1\. A published drinking window for this exact wine and vintage[\s\S]*2\. [\s\S]*other vintages[\s\S]*3\. The grape, appellation, quality tier[\s\S]*4\. Broad style rules/,
    );
    expect(body.instructions).toContain("2026"); // the current year, for non-vintage wines
    expect(body.instructions).toMatch(/Do not quote/);
    expect(body.input[0].content[0].text).toContain('"producer": "Castello Vennaro"');
    const { properties } = body.text.format.schema;
    expect(properties.rung.enum).toEqual([1, 2, 3, 4]);
    expect(properties.confidence.enum).toEqual(["high", "medium", "low"]);
  });

  it("lists the cellar with ids and statuses when recommending, without web search", async () => {
    const cellar: CellarBottle[] = [
      { bottleId: 7, wine, status: "peak" },
      { bottleId: 9, wine: { ...wine, name: "Young one" }, status: null },
    ];
    const { ai, sent } = setup(() => json(reply(JSON.stringify({ picks: [] }))));
    await ai.recommend(cellar, { description: "Friday dinner", guests: 4, menu: "roast lamb" });
    const { body } = sent();
    const payload = JSON.parse(body.input[0].content[0].text.split("\n").slice(1).join("\n"));
    expect(payload.occasion).toEqual({ description: "Friday dinner", guests: 4, menu: "roast lamb", maxPicks: 3 });
    expect(payload.bottles.map((b: { bottleId: number; status: string | null }) => [b.bottleId, b.status])).toEqual([
      [7, "peak"],
      [9, null],
    ]);
    expect(body.tools).toBeUndefined();
    expect(body.instructions).toMatch(/Prefer bottles whose status is peak or drink_up/);
    expect(body.instructions).toMatch(/Avoid hold unless/);
  });

  it("rejects an empty or unsupported photo before sending anything", async () => {
    const { ai, fetchMock } = setup(() => json(reply("{}")));
    await expect(ai.readLabel({ data: new Uint8Array(), mediaType: "image/jpeg" })).rejects.toThrow(/empty/);
    await expect(ai.readLabel({ data: photo.data, mediaType: "image/heic" })).rejects.toThrow(/JPEG, PNG, WebP or GIF/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("mapping readLabel", () => {
  it("tidies the fields", async () => {
    const { ai } = setup(() => json(reply(JSON.stringify(label()))));
    expect(await ai.readLabel(photo)).toEqual({ ...wine });
  });

  it("keeps non-vintage as null and drops years that cannot be a vintage", async () => {
    for (const vintage of [null, 16, 2028, 2016.5, "2016"]) {
      const { ai } = setup(() => json(reply(JSON.stringify(label({ vintage })))));
      expect((await ai.readLabel(photo)).vintage).toBeNull();
    }
    const { ai } = setup(() => json(reply(JSON.stringify(label({ vintage: 2027 })))));
    expect((await ai.readLabel(photo)).vintage).toBe(2027); // next year's label can already be printed
  });

  it("turns blanks and unknown values into null", async () => {
    const { ai } = setup(() =>
      json(reply(JSON.stringify(label({ appellation: "  ", region: null, colour: "purple", style: "", grapes: null })))),
    );
    expect(await ai.readLabel(photo)).toMatchObject({
      appellation: null,
      region: null,
      colour: null,
      style: null,
      grapes: [],
    });
  });
});

describe("mapping researchWine", () => {
  it("returns the typed result", async () => {
    const { ai } = setup(() => json(reply(JSON.stringify(research()))));
    expect(await ai.researchWine(wine)).toEqual(
      // The sample answer says nothing about the wine's place or grapes, and has no profile or price.
      { ...research({ sources: [{ title: "Sample vintage report", url: "https://example.com/vintages/2016" }] }), details: null, profile: null, price: null },
    );
  });

  it("holds the answer to the confidence ladder", async () => {
    expect(confidenceForRung(1, "high")).toBe("high");
    expect(confidenceForRung(1, "low")).toBe("high");
    expect(confidenceForRung(2, "high")).toBe("medium");
    expect(confidenceForRung(3, "high")).toBe("medium");
    expect(confidenceForRung(3, "low")).toBe("low");
    expect(confidenceForRung(4, "high")).toBe("low");

    const { ai } = setup(() => json(reply(JSON.stringify(research({ rung: 4, confidence: "high" })))));
    expect(await ai.researchWine(wine)).toMatchObject({ rung: 4, confidence: "low" });
  });

  it("merges listed sources with web citations, dropping duplicates and anything that is not a web link", async () => {
    const text = JSON.stringify(
      research({
        sources: [
          { title: "Sample vintage report", url: "https://example.com/vintages/2016", about: "vintage" },
          { title: "", url: "https://example.org/untitled", about: "wine" },
          { title: "Not a link", url: "javascript:alert(1)", about: "wine" },
          { title: "Nonsense", url: "see the producer", about: "producer" },
        ],
      }),
    );
    const annotations = [
      { type: "url_citation", title: "Duplicate", url: "https://example.com/vintages/2016" },
      { type: "url_citation", title: "Producer page", url: "https://example.net/rocche-alte" },
      { type: "file_citation", file_id: "file_1" },
    ];
    const before = [{ type: "web_search_call", id: "ws_1", status: "completed" }];
    const { ai } = setup(() => json(reply(text, { annotations, before })));
    expect((await ai.researchWine(wine)).sources).toEqual([
      { title: "Sample vintage report", url: "https://example.com/vintages/2016" },
      { title: "example.org", url: "https://example.org/untitled" },
      { title: "Producer page", url: "https://example.net/rocche-alte" },
    ]);
  });

  it("keeps a partly unknown window and drops impossible coordinates", async () => {
    const { ai } = setup(() =>
      json(reply(JSON.stringify(research({ readyFrom: null, peak: null, origin: { lat: 144, lng: 7, basis: "appellation" } })))),
    );
    expect(await ai.researchWine(wine)).toMatchObject({ readyFrom: null, peak: null, drinkBy: 2040, origin: null });
  });

  it("lists only pages about the wine, producer, vintage or region as sources", async () => {
    const text = JSON.stringify(
      research({
        sources: [
          { title: "Sample tasting note", url: "https://example.com/rocche-alte-2016", about: "wine" },
          { title: "Castello Vennaro", url: "https://example.com/vennaro", about: "producer" },
          { title: "Barolo in 2016", url: "https://example.com/vintages/2016", about: "vintage" },
          { title: "About Barolo", url: "https://example.com/barolo", about: "region" },
          { title: "Where is Barolo", url: "https://example.org/places/barolo/", about: "location" },
          { title: "No subject given", url: "https://example.org/unsorted" },
          { title: "A subject that is not one", url: "https://example.org/other", about: "geography" },
        ],
      }),
    );
    const annotations = [
      // Cited by the search too, but the model said it was only used to find the place.
      { type: "url_citation", title: "Where is Barolo", url: "https://example.org/places/barolo#map" },
      { type: "url_citation", title: "Latitude and longitude of Barolo", url: "https://example.net/italy/barolo" },
      { type: "url_citation", title: "Barolo", url: "https://example.net/gps-coordinates/barolo" },
      { type: "url_citation", title: "Grower profile", url: "https://example.net/growers/vennaro" },
    ];
    const { ai } = setup(() => json(reply(text, { annotations })));
    expect((await ai.researchWine(wine)).sources).toEqual([
      { title: "Sample tasting note", url: "https://example.com/rocche-alte-2016" },
      { title: "Castello Vennaro", url: "https://example.com/vennaro" },
      { title: "Barolo in 2016", url: "https://example.com/vintages/2016" },
      { title: "About Barolo", url: "https://example.com/barolo" },
      { title: "Grower profile", url: "https://example.net/growers/vennaro" },
    ]);
  });

  it("keeps a page listed both as a source and as location only, and borrows a title from the citation", async () => {
    const text = JSON.stringify(
      research({
        sources: [
          { title: "", url: "https://example.com/barolo", about: "location" },
          { title: "", url: "https://example.com/barolo/", about: "region" },
        ],
      }),
    );
    const annotations = [{ type: "url_citation", title: "About Barolo", url: "https://example.com/barolo" }];
    const { ai } = setup(() => json(reply(text, { annotations })));
    expect((await ai.researchWine(wine)).sources).toEqual([{ title: "About Barolo", url: "https://example.com/barolo/" }]);
  });

  it.each(["producer", "appellation", "region"])("keeps a point whose basis is the %s", async (basis) => {
    const { ai } = setup(() => json(reply(JSON.stringify(research({ origin: { lat: 44.61, lng: 7.94, basis } })))));
    expect((await ai.researchWine(wine)).origin).toEqual({ lat: 44.61, lng: 7.94, basis });
  });

  it.each([
    ["the middle of a large area", { lat: 36.78, lng: -119.42, basis: "area_centre" }],
    ["no basis", { lat: 36.78, lng: -119.42 }],
    ["a basis that is not one", { lat: 36.78, lng: -119.42, basis: "search" }],
  ])("drops a point that came with %s", async (_, origin) => {
    const { ai } = setup(() => json(reply(JSON.stringify(research({ origin })))));
    expect(await ai.researchWine(wine)).toMatchObject({ origin: null, rung: 2, drinkBy: 2040 });
  });

  it("tells the model both rules and gives it a way to say what each page and point is", async () => {
    const { ai, sent } = setup(() => json(reply(JSON.stringify(research()))));
    await ai.researchWine(wine);
    const { instructions, text } = sent().body;
    expect(instructions).toContain("opened only to find where a place is");
    expect(instructions).toContain("is not a source");
    expect(instructions).toContain("whole state or a whole country");
    expect(instructions).toContain("never use coordinates from a page that gives the geographic center");
    const { sources, origin } = text.format.schema.properties;
    expect(sources.items.properties.about.enum).toEqual(["wine", "producer", "vintage", "region", "location"]);
    expect(sources.items.required).toContain("about");
    expect(origin.anyOf[0].properties.basis.enum).toEqual(["producer", "appellation", "region", "area_centre"]);
    expect(origin.anyOf[0].required).toContain("basis");
  });

  it("makes the reason one line", async () => {
    const { ai } = setup(() => json(reply(JSON.stringify(research({ reason: " A broad rule\nfor a red. " })))));
    expect((await ai.researchWine(wine)).reason).toBe("A broad rule for a red.");
  });

  it.each([
    ["a window out of order", research({ readyFrom: 2035, peak: 2030 }), /out of order/],
    ["no rung", research({ rung: 5 }), /rung/],
    ["no confidence", research({ confidence: "certain" }), /confidence/],
    ["no reason", research({ reason: " " }), /reason/],
  ])("rejects %s", async (_what, document, message) => {
    const { ai } = setup(() => json(reply(JSON.stringify(document))));
    await expect(ai.researchWine(wine)).rejects.toThrow(AiResponseError);
    await expect(ai.researchWine(wine)).rejects.toThrow(message);
  });
});

describe("mapping recommend", () => {
  const cellar: CellarBottle[] = [1, 2, 3, 4].map((bottleId) => ({
    bottleId,
    wine: { ...wine, name: `Wine ${bottleId}` },
    status: "peak" as const,
  }));

  it("returns only bottles that are in the cellar, each once", async () => {
    const picks = [
      { bottleId: 2, reason: "Nebbiolo and roast lamb get on well." },
      { bottleId: 99, reason: "Invented." },
      { bottleId: 2, reason: "Again." },
      { bottleId: "3", reason: "Wrong type." },
      { bottleId: 4, reason: "  " },
    ];
    const { ai } = setup(() => json(reply(JSON.stringify({ picks }))));
    expect(await ai.recommend(cellar, { description: "Dinner", maxPicks: 5 })).toEqual({
      picks: [
        { bottleId: 2, reason: "Nebbiolo and roast lamb get on well." },
        { bottleId: 4, reason: "A good match for the occasion." },
      ],
    });
  });

  it("never returns more than maxPicks", async () => {
    const picks = cellar.map((b) => ({ bottleId: b.bottleId, reason: "Fine." }));
    const { ai } = setup(() => json(reply(JSON.stringify({ picks }))));
    expect((await ai.recommend(cellar, { description: "Dinner" })).picks).toHaveLength(3);
    expect((await ai.recommend(cellar, { description: "Dinner", maxPicks: 1 })).picks).toEqual([
      { bottleId: 1, reason: "Fine." },
    ]);
  });

  it("does not ask at all when there is nothing to choose", async () => {
    const { ai, fetchMock } = setup(() => json(reply("{}")));
    expect(await ai.recommend([], { description: "Dinner" })).toEqual({ picks: [] });
    expect(await ai.recommend(cellar, { description: "Dinner", maxPicks: 0 })).toEqual({ picks: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("when OpenAI does not give a usable answer", () => {
  const apiError = (status: number, message: string, headers: Record<string, string> = {}) =>
    json({ error: { message, type: "error" } }, { status, headers });

  it("treats a rejected key as a configuration error, without echoing the key", async () => {
    const { ai } = setup(() => apiError(401, "Incorrect API key provided."));
    const error = await ai.researchWine(wine).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiConfigurationError);
    expect((error as Error).message).toMatch(/did not accept the credentials \(HTTP 401\): Incorrect API key/);
    expect((error as Error).message).not.toContain(KEY);
  });

  it("reports a rate limit with how long to wait", async () => {
    const { ai } = setup(() => apiError(429, "Rate limit reached.", { "retry-after": "20" }));
    const error = await ai.researchWine(wine).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiRateLimitError);
    expect((error as AiRateLimitError).retryAfterSeconds).toBe(20);

    const bare = setup(() => apiError(429, "Rate limit reached."));
    const second = await bare.ai.researchWine(wine).catch((e: unknown) => e);
    expect((second as AiRateLimitError).retryAfterSeconds).toBeNull();
  });

  it("reports other HTTP errors, even when the body is not JSON", async () => {
    const { ai } = setup(() => new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(ai.researchWine(wine)).rejects.toThrow(/OpenAI returned an error \(HTTP 502\)\./);
    await expect(ai.researchWine(wine)).rejects.toThrow(AiError);
  });

  it("reports a network failure and a timeout plainly", async () => {
    const offline = setup(() => Promise.reject(new TypeError("fetch failed")));
    await expect(offline.ai.researchWine(wine)).rejects.toThrow(/Could not reach OpenAI/);

    const slow = setup(() => Promise.reject(new DOMException("timed out", "TimeoutError")));
    await expect(slow.ai.researchWine(wine)).rejects.toThrow(/took too long/);
    await expect(slow.ai.researchWine(wine)).rejects.toBeInstanceOf(AiTimeoutError);
  });

  it("keeps the API's code and request id, and tells a 5xx and a bad photo apart", async () => {
    const photo = setup(() =>
      json({ error: { message: "Bad image.", code: "invalid_image_format" } }, { status: 400, headers: { "x-request-id": "req_1" } }),
    );
    const image = { data: new Uint8Array([1]), mediaType: "image/jpeg" as const };
    const bad = await photo.ai.readLabel(image).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(AiPhotoError);
    expect(bad).toMatchObject({ code: "invalid_image_format", requestId: "req_1" });

    const down = setup(() => new Response("bad gateway", { status: 502 }));
    const error = await down.ai.readLabel(image).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiUnavailableError);
    expect(error).toMatchObject({ code: "http_502", requestId: null });
  });

  it.each([
    ["text that is not JSON", reply("Here is your answer: Barolo."), /not valid JSON/],
    ["a JSON array", reply("[1, 2]"), /not a JSON object/],
    ["no message", { status: "completed", output: [] }, /empty answer/],
    ["an unfinished answer", { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] }, /did not finish the answer \(max_output_tokens\)/],
  ])("rejects %s", async (_what, body, message) => {
    const { ai } = setup(() => json(body));
    await expect(ai.researchWine(wine)).rejects.toThrow(AiResponseError);
    await expect(ai.researchWine(wine)).rejects.toThrow(message);
  });

  it("reports a refusal and an error carried in the body", async () => {
    const refused = setup(() =>
      json({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't help with that." }] }] }),
    );
    await expect(refused.ai.readLabel(photo)).rejects.toThrow(/declined the request: I can't help with that\./);

    const failed = setup(() => json({ status: "failed", error: { message: "The model is overloaded." }, output: [] }));
    await expect(failed.ai.researchWine(wine)).rejects.toThrow(/could not answer: The model is overloaded\./);
  });

  it("rejects a reply that is not JSON at all", async () => {
    const { ai } = setup(() => new Response("not json", { status: 200 }));
    await expect(ai.researchWine(wine)).rejects.toThrow(AiResponseError);
  });
});

describe("the OpenAI provider's code", () => {
  it("uses no SDK: it imports only its own files and the seam types", () => {
    const dir = join(process.cwd(), "lib/ai/openai");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const source = readFileSync(join(dir, file), "utf8");
      const imports = [...source.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)"/gms)].map((m) => m[1]);
      for (const specifier of imports) expect(specifier, file).toMatch(/^\.\.?\//);
    }
  });
});
