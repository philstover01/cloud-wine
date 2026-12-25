// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  AiConfigurationError,
  AiError,
  AiNotPermittedError,
  AiPhotoError,
  AiRateLimitError,
  AiTimeoutError,
  AiResponseError,
  AiSignInRequiredError,
  AiUnavailableError,
  AiUnsupportedError,
  AiUsageLimitError,
  availableAiProviders,
  getHostAiProvider,
  type CellarBottle,
  type WineDetails,
} from "@/lib/ai";
import { createChatGptProvider } from "@/lib/ai/chatgpt";
import { readCredentials } from "@/lib/ai/chatgpt/credentials";
import { chooseModel } from "@/lib/ai/chatgpt/models";
import {
  REJECTED_FIELDS,
  assertPlanUsageRequest,
  buildReadLabelRequest,
  buildRecommendRequest,
  buildResearchRequest,
} from "@/lib/ai/chatgpt/requests";
import {
  MODELS,
  NOW,
  RESPONSES,
  TOKEN,
  captureConsole,
  completed,
  json,
  mockFetch,
  now,
  saveAccount,
  sse,
  tempDataDir,
  tokenReply,
  type Handler,
} from "./helpers";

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

const label = JSON.stringify({ ...wine });
const research = JSON.stringify({
  readyFrom: 2026,
  peak: 2032,
  drinkBy: 2040,
  rung: 2,
  confidence: "medium",
  reason: "Earlier vintages of this wine drank well from ten years on.",
  sources: [
    { title: "Vennaro vintages", url: "https://example.com/vennaro", about: "wine" },
    { title: "Map of Piedmont", url: "https://example.com/map-of-piedmont", about: "location" },
  ],
  origin: { lat: 44.61, lng: 7.94, basis: "appellation" },
});
const jpeg = { data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), mediaType: "image/jpeg" };

const modelList = () =>
  json({
    models: [
      { slug: "hidden-model", display_name: "Hidden", visibility: "hide" },
      { slug: "model-alpha", display_name: "Alpha", visibility: "list" },
      { slug: "model-beta", display_name: "Beta", visibility: "list" },
    ],
  });

async function setup(responses: Handler, options: { env?: Record<string, string>; routes?: Record<string, Handler>; account?: Parameters<typeof saveAccount>[1] | false } = {}) {
  const dataDir = tempDataDir();
  const account = options.account === false ? null : await saveAccount(dataDir, options.account);
  const mock = mockFetch({ [MODELS]: modelList, [RESPONSES]: responses, ...options.routes });
  const waits: number[] = [];
  const logs: string[] = [];
  const ai = createChatGptProvider({
    dataDir,
    env: options.env ?? {},
    fetch: mock.fetch,
    now,
    sleep: async (ms) => void waits.push(ms),
    log: (message) => void logs.push(message),
  });
  return { ai, mock, dataDir, account, waits, logs };
}

const failure = (code: string, status: number, extra: Record<string, unknown> = {}) => () =>
  json({ error: { code, message: `details for ${code}`, ...extra } }, status, { "x-request-id": "req_test_123" });

describe("plan-usage request builder", () => {
  const bodies = () => [
    buildReadLabelRequest("model-alpha", jpeg),
    buildResearchRequest("model-alpha", wine, 2026),
    buildRecommendRequest("model-alpha", [{ bottleId: 1, wine, status: "peak" }], { description: "Friday dinner" }),
  ];

  it("always streams, never stores, sends input as an array and instructions outside it", () => {
    for (const body of bodies()) {
      expect(body.stream).toBe(true);
      expect(body.store).toBe(false);
      expect(Array.isArray(body.input)).toBe(true);
      expect(body.input.every((item) => item.role === "user")).toBe(true);
      expect(body.instructions.length).toBeGreaterThan(50);
      expect(body.model).toBe("model-alpha");
    }
  });

  it("never sends a field plan usage rejects", () => {
    for (const body of bodies()) {
      for (const field of REJECTED_FIELDS) expect(body).not.toHaveProperty(field);
      expect(Object.keys(body).sort()).toEqual(expect.arrayContaining(["input", "instructions", "model", "store", "stream"]));
    }
  });

  it("sends the label photo inline as image input, and web search only for research", () => {
    const [read, researchBody, recommend] = bodies();
    const image = read.input[0].content.find((part) => part.type === "input_image");
    expect(image?.image_url).toBe(`data:image/jpeg;base64,${Buffer.from(jpeg.data).toString("base64")}`);
    expect(read.tools).toBeUndefined();
    expect(researchBody.tools).toEqual([{ type: "web_search" }]);
    expect(researchBody.instructions).toContain("confidence ladder");
    expect(recommend.tools).toBeUndefined();
  });

  it("refuses a photo that is empty or not an accepted image type", () => {
    expect(() => buildReadLabelRequest("m", { data: new Uint8Array(), mediaType: "image/jpeg" })).toThrow(AiError);
    expect(() => buildReadLabelRequest("m", { data: jpeg.data, mediaType: "image/heic" })).toThrow(/JPEG, PNG, WebP or GIF/);
  });

  it("guards every body before it is sent", () => {
    const good = { ...bodies()[0] } as Record<string, unknown>;
    expect(() => assertPlanUsageRequest(good)).not.toThrow();
    for (const field of REJECTED_FIELDS) {
      expect(() => assertPlanUsageRequest({ ...good, [field]: 1 })).toThrow(new RegExp(field));
    }
    expect(() => assertPlanUsageRequest({ ...good, stream: false })).toThrow(/stream/);
    expect(() => assertPlanUsageRequest({ ...good, store: true })).toThrow(/store/);
    expect(() => assertPlanUsageRequest({ ...good, input: "Read this" })).toThrow(/array/);
    expect(() => assertPlanUsageRequest({ ...good, input: [{ role: "system", content: [] }] })).toThrow(/system-role/);
    expect(() => assertPlanUsageRequest({ ...good, model: "" })).toThrow(/model/);
    expect(() => assertPlanUsageRequest({ ...good, reasoning: {} })).toThrow(/unexpected/);
  });
});

describe("model choice", () => {
  const models = [
    { slug: "model-alpha", displayName: "Alpha" },
    { slug: "model-beta", displayName: "Beta" },
  ];

  it("takes the first listed model, or CHATGPT_MODEL when the account lists it", () => {
    expect(chooseModel(models, null)).toBe("model-alpha");
    expect(chooseModel(models, "model-beta")).toBe("model-beta");
    expect(() => chooseModel(models, "model-gone")).toThrow(AiConfigurationError);
    expect(() => chooseModel([], null)).toThrow(AiNotPermittedError);
  });

  it("asks GET /v1/models with the bearer token, keeps only visibility \"list\" in server order, and asks once", async () => {
    const { ai, mock } = await setup(() => sse(completed(label)));
    await ai.readLabel(jpeg);
    await ai.readLabel(jpeg);
    expect(mock.calls(MODELS)).toHaveLength(1);
    expect(mock.calls(MODELS)[0].headers.authorization).toBe("Bearer access-secret-1");
    expect(mock.calls(RESPONSES)[0].json().model).toBe("model-alpha");
  });

  it("uses CHATGPT_MODEL when set, and explains when the account does not list it", async () => {
    const chosen = await setup(() => sse(completed(label)), { env: { CHATGPT_MODEL: "model-beta" } });
    await chosen.ai.readLabel(jpeg);
    expect(chosen.mock.calls(RESPONSES)[0].json().model).toBe("model-beta");

    const missing = await setup(() => sse(completed(label)), { env: { CHATGPT_MODEL: "model-gone" } });
    await expect(missing.ai.readLabel(jpeg)).rejects.toThrow(/model-alpha, model-beta/);
    expect(missing.mock.calls(RESPONSES)).toHaveLength(0);
  });
});

describe("operations on plan usage", () => {
  it("reads a label: bearer token, streamed, to the public Responses endpoint", async () => {
    const { ai, mock } = await setup(() => sse(completed(label)));
    expect(await ai.readLabel(jpeg)).toEqual(wine);
    const [call] = mock.calls(RESPONSES);
    expect(call.init?.method).toBe("POST");
    expect(call.headers.authorization).toBe("Bearer access-secret-1");
    expect(call.headers["content-type"]).toBe("application/json");
    const body = call.json();
    expect(body).toMatchObject({ stream: true, store: false, model: "model-alpha" });
    for (const field of REJECTED_FIELDS) expect(body).not.toHaveProperty(field);
    expect(JSON.stringify(body)).toContain("input_image");
  });

  it("researches a wine with web search, and keeps cited pages as sources", async () => {
    const { ai, mock } = await setup(() =>
      sse(completed(research, [{ type: "url_citation", title: "Barolo 2016", url: "https://example.com/barolo-2016" }])),
    );
    const result = await ai.researchWine(wine);
    expect(result).toMatchObject({ readyFrom: 2026, peak: 2032, drinkBy: 2040, rung: 2, confidence: "medium" });
    // The page used only to find the place is not a source.
    expect(result.sources.map((s) => s.url)).toEqual(["https://example.com/vennaro", "https://example.com/barolo-2016"]);
    expect(result.origin).toEqual({ lat: 44.61, lng: 7.94, basis: "appellation" });
    expect(mock.calls(RESPONSES)[0].json().tools).toEqual([{ type: "web_search" }]);
  });

  it("recommends only bottles in the cellar, and does not ask when there is nothing to choose from", async () => {
    const cellar: CellarBottle[] = [{ bottleId: 7, wine, status: "peak" }];
    const picks = JSON.stringify({ picks: [{ bottleId: 7, reason: "At its best with the lamb." }, { bottleId: 99, reason: "Invented." }] });
    const { ai, mock } = await setup(() => sse(completed(picks)));
    expect(await ai.recommend(cellar, { description: "Sunday lunch" })).toEqual({ picks: [{ bottleId: 7, reason: "At its best with the lamb." }] });
    expect(await ai.recommend([], { description: "Sunday lunch" })).toEqual({ picks: [] });
    expect(mock.calls(RESPONSES)).toHaveLength(1);
  });

  it("is the provider behind AI_PROVIDER=chatgpt", async () => {
    expect(availableAiProviders()).toContain("chatgpt");
    const dataDir = tempDataDir();
    // On the host, by hand: no paired device says who is asking. (Requests from the app name a member: tests/auth/whose-plan.test.ts.)
    const ai = getHostAiProvider({ AI_PROVIDER: "chatgpt", DATA_DIR: dataDir });
    expect(ai.name).toBe("chatgpt");
    // Nobody has signed in: a clear message, not a crash, and no request.
    const error = await ai.readLabel(jpeg).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiSignInRequiredError);
    expect((error as Error).message).toContain("npm run signin");
  });
});

describe("whose plan", () => {
  it("asks for sign-in when nobody is signed in", async () => {
    const { ai, mock } = await setup(() => sse(completed(label)), { account: false });
    await expect(ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiSignInRequiredError);
    expect(mock.fn).not.toHaveBeenCalled();
  });

  it("never picks between two signed-in people; a named account uses only its own token", async () => {
    const { ai, mock, dataDir } = await setup(() => sse(completed(label)));
    const second = await saveAccount(dataDir, { sub: "user-sub-2", email: "second@example.com", accessToken: "access-secret-b", refreshToken: "refresh-secret-b" });
    await expect(ai.readLabel(jpeg)).rejects.toThrow(/whose plan/);
    expect(mock.fn).not.toHaveBeenCalled();

    const named = createChatGptProvider({ dataDir, env: {}, fetch: mock.fetch, now, accountId: second.id });
    await named.readLabel(jpeg);
    expect(mock.calls(RESPONSES).map((call) => call.headers.authorization)).toEqual(["Bearer access-secret-b"]);
    expect(mock.calls(MODELS).map((call) => call.headers.authorization)).toEqual(["Bearer access-secret-b"]);
  });

  it("does not fall back to another person when the named account is signed out", async () => {
    const { mock, dataDir } = await setup(() => sse(completed(label)));
    const second = await saveAccount(dataDir, { sub: "user-sub-2", accessToken: null, refreshToken: null });
    const named = createChatGptProvider({ dataDir, env: {}, fetch: mock.fetch, now, accountId: second.id });
    await expect(named.readLabel(jpeg)).rejects.toBeInstanceOf(AiSignInRequiredError);
    expect(mock.fn).not.toHaveBeenCalled();
  });
});

describe("streamed replies", () => {
  it("falls back to the text deltas when the completed event carries no output", async () => {
    const { ai } = await setup(() =>
      sse([
        { type: "response.output_text.delta", delta: label.slice(0, 10) },
        { type: "response.output_text.delta", delta: label.slice(10) },
        { type: "response.completed", response: { id: "resp_test", status: "completed", output: [] } },
      ]),
    );
    expect(await ai.readLabel(jpeg)).toEqual(wine);
  });

  it("reads events split across chunks and CRLF line endings", async () => {
    const text = completed(label).map((event) => `event: ${String(event.type)}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join("");
    const bytes = new TextEncoder().encode(text);
    const { ai } = await setup(() => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let i = 0; i < bytes.length; i += 37) controller.enqueue(bytes.slice(i, i + 37));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    });
    expect(await ai.readLabel(jpeg)).toEqual(wine);
  });

  it("fails when the stream ends without response.completed", async () => {
    const { ai } = await setup(() => sse([{ type: "response.output_text.delta", delta: label }]));
    await expect(ai.readLabel(jpeg)).rejects.toThrow(/stopped before it was finished/);
  });

  it("fails on response.incomplete and on a plain response.failed", async () => {
    const incomplete = await setup(() => sse([{ type: "response.incomplete", response: { incomplete_details: { reason: "content_filter" } } }]));
    await expect(incomplete.ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiResponseError);
    const failed = await setup(() => sse([{ type: "response.failed", response: { error: { code: "server_error", message: "Something broke" } } }]));
    await expect(failed.ai.readLabel(jpeg)).rejects.toThrow(/Something broke/);
  });

  it.each([
    ["subscription_sharing_usage_limit_exceeded", AiUsageLimitError],
    ["subscription_sharing_usage_unavailable", AiUnavailableError],
  ])("handles %s arriving mid-stream as response.failed", async (code, type) => {
    const { ai } = await setup(() =>
      sse([
        { type: "response.output_text.delta", delta: "{" },
        { type: "response.failed", response: { id: "resp_test", error: { code, message: "limit" } } },
      ]),
    );
    await expect(ai.readLabel(jpeg)).rejects.toBeInstanceOf(type);
  });
});

describe("structured errors", () => {
  it("subscription_sharing_user_not_eligible: explains, with no retry and no sign-in loop", async () => {
    const { ai, mock } = await setup(failure("subscription_sharing_user_not_eligible", 403));
    const error = await ai.readLabel(jpeg).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiNotPermittedError);
    expect(error).not.toBeInstanceOf(AiSignInRequiredError);
    expect(error).toMatchObject({ code: "subscription_sharing_user_not_eligible", requestId: "req_test_123" });
    expect(mock.calls(RESPONSES)).toHaveLength(1);
    expect(mock.calls(TOKEN)).toHaveLength(0);
  });

  it("subscription_sharing_usage_limit_exceeded: pauses, points to ChatGPT settings, guesses no reset time, does not retry", async () => {
    const { ai, mock, waits } = await setup(() =>
      json({ error: { code: "subscription_sharing_usage_limit_exceeded" } }, 429, { "retry-after": "30" }),
    );
    const error = await ai.researchWine(wine).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiUsageLimitError);
    expect(error).not.toBeInstanceOf(AiRateLimitError);
    expect((error as Error).message).toMatch(/ChatGPT settings → Usage/);
    expect((error as Error).message).not.toMatch(/\d+ (seconds|minutes|hours)|reset/i);
    expect(error).not.toHaveProperty("retryAfterSeconds");
    expect(mock.calls(RESPONSES)).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it.each(["subscription_sharing_usage_unavailable", "subscription_sharing_user_unavailable"])(
    "%s: keeps credentials and retries with bounded backoff",
    async (code) => {
      let attempts = 0;
      const recovering = await setup(() => {
        attempts += 1;
        return attempts < 3 ? failure(code, 503)() : sse(completed(JSON.stringify({ picks: [] })));
      });
      const cellar = [{ bottleId: 1, wine, status: null }];
      expect(await recovering.ai.recommend(cellar, { description: "Supper" })).toEqual({ picks: [] });
      expect(recovering.waits).toEqual([1000, 4000]);

      const down = await setup(failure(code, 503));
      await expect(down.ai.researchWine(wine)).rejects.toBeInstanceOf(AiUnavailableError);
      expect(down.mock.calls(RESPONSES)).toHaveLength(3);
      expect((await readCredentials(down.account!.id, { dataDir: down.dataDir }))?.refreshToken).toBe("refresh-secret-1");
    },
  );

  it("subscription_sharing_unsupported_capability on the text format: removes it and sends a different body once", async () => {
    let attempts = 0;
    const { ai, mock } = await setup(() => {
      attempts += 1;
      return attempts === 1 ? failure("subscription_sharing_unsupported_capability", 400, { param: "text.format" })() : sse(completed(label));
    });
    expect(await ai.readLabel(jpeg)).toEqual(wine);
    const [first, second] = mock.calls(RESPONSES).map((call) => call.json());
    expect(first).toHaveProperty("text");
    expect(second).not.toHaveProperty("text");
    expect(second).toMatchObject({ stream: true, store: false });
  });

  it("subscription_sharing_unsupported_capability on the operation itself: reports the part and never resends the same body", async () => {
    const tools = await setup(failure("subscription_sharing_unsupported_capability", 400, { param: "tools[0]" }));
    const error = await tools.ai.researchWine(wine).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiUnsupportedError);
    expect(error).toMatchObject({ param: "tools[0]" });
    expect(tools.mock.calls(RESPONSES)).toHaveLength(1);

    const stubborn = await setup(failure("subscription_sharing_unsupported_capability", 400, { param: "text.format" }));
    await expect(stubborn.ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiUnsupportedError);
    expect(stubborn.mock.calls(RESPONSES)).toHaveLength(2);
  });

  it("subscription_sharing_route_not_supported: fails without retrying", async () => {
    const { ai, mock } = await setup(failure("subscription_sharing_route_not_supported", 403));
    await expect(ai.readLabel(jpeg)).rejects.toThrow(/route/);
    expect(mock.calls(RESPONSES)).toHaveLength(1);
  });

  it.each(["chatpass_v2_scope_not_authorized", "chatpass_v2_invalid_authorization_context"])(
    "%s: a grant problem, not retried",
    async (code) => {
      const { ai, mock } = await setup(failure(code, 403));
      await expect(ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiNotPermittedError);
      expect(mock.calls(RESPONSES)).toHaveLength(1);
      expect(mock.calls(TOKEN)).toHaveLength(0);
    },
  );

  it("subscription_sharing_invalid_user: logs the request ID, refreshes once, and carries on with the new token", async () => {
    let attempts = 0;
    const { ai, mock, logs } = await setup(
      () => {
        attempts += 1;
        return attempts === 1 ? failure("subscription_sharing_invalid_user", 401)() : sse(completed(label));
      },
      { routes: { [TOKEN]: () => json(tokenReply({ access_token: "access-secret-2", refresh_token: "refresh-secret-2" })) } },
    );
    expect(await ai.readLabel(jpeg)).toEqual(wine);
    expect(mock.calls(TOKEN)).toHaveLength(1);
    expect(mock.calls(RESPONSES).map((call) => call.headers.authorization)).toEqual(["Bearer access-secret-1", "Bearer access-secret-2"]);
    expect(logs).toEqual([expect.stringContaining("req_test_123")]);
    expect(logs.join()).not.toMatch(/secret/);
  });

  it("subscription_sharing_invalid_user: asks for sign-in again only after a terminal refresh error", async () => {
    const stillRefused = await setup(failure("subscription_sharing_invalid_user", 401), {
      routes: { [TOKEN]: () => json(tokenReply({ access_token: "access-secret-2", refresh_token: "refresh-secret-2" })) },
    });
    const error = await stillRefused.ai.readLabel(jpeg).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiError);
    expect(error).not.toBeInstanceOf(AiSignInRequiredError);
    expect(stillRefused.mock.calls(RESPONSES)).toHaveLength(2);
    expect((await readCredentials(stillRefused.account!.id, { dataDir: stillRefused.dataDir }))?.refreshToken).toBe("refresh-secret-2");

    const lapsed = await setup(failure("subscription_sharing_invalid_user", 401), {
      routes: { [TOKEN]: () => json({ error: "refresh_token_invalidated" }, 400) },
    });
    await expect(lapsed.ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiSignInRequiredError);
    expect((await readCredentials(lapsed.account!.id, { dataDir: lapsed.dataDir }))?.refreshToken).toBeNull();
  });

  it("plain 401, 403 and 503 with a {detail} body: handled by status, and the diagnostic text is not shown", async () => {
    const detail = (status: number) => () => json({ detail: "internal diagnostic text" }, status);

    const forbidden = await setup(detail(403));
    const refused = await forbidden.ai.readLabel(jpeg).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(AiNotPermittedError);
    expect((refused as Error).message).not.toContain("diagnostic");

    const unavailable = await setup(detail(503));
    await expect(unavailable.ai.researchWine(wine)).rejects.toBeInstanceOf(AiUnavailableError);
    expect(unavailable.mock.calls(RESPONSES)).toHaveLength(3);

    const unauthorised = await setup(detail(401), { routes: { [TOKEN]: () => json({ error: "invalid_grant" }, 400) } });
    await expect(unauthorised.ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiSignInRequiredError);
  });

  it("a label read is asked for once: the phone does the one retry itself", async () => {
    const down = await setup(failure("subscription_sharing_usage_unavailable", 503));
    const error = await down.ai.readLabel(jpeg).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiUnavailableError);
    expect(error).toMatchObject({ code: "subscription_sharing_usage_unavailable", requestId: "req_test_123" });
    expect(down.mock.calls(RESPONSES)).toHaveLength(1);
    expect(down.waits).toEqual([]);

    const slow = await setup(() => {
      throw new DOMException("timed out", "TimeoutError");
    });
    await expect(slow.ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiTimeoutError);
  });

  it("a photo it cannot open is told apart from other refusals", async () => {
    const { ai } = await setup(failure("invalid_image_format", 400));
    await expect(ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiPhotoError);
  });

  it("a plain 429 is an ordinary slow-down with the wait the server gave", async () => {
    const { ai } = await setup(() => json({ error: { message: "Too many requests" } }, 429, { "retry-after": "12" }));
    const error = await ai.readLabel(jpeg).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiRateLimitError);
    expect(error).toMatchObject({ retryAfterSeconds: 12 });
  });

  it("the same errors are handled when the model list is refused", async () => {
    const { ai, mock } = await setup(() => sse(completed(label)), {
      routes: { [MODELS]: failure("subscription_sharing_user_not_eligible", 403) },
    });
    await expect(ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiNotPermittedError);
    expect(mock.calls(RESPONSES)).toHaveLength(0);
  });

  it("reports a network failure without touching the credentials", async () => {
    const { ai, account, dataDir } = await setup(() => {
      throw new TypeError("fetch failed");
    });
    await expect(ai.readLabel(jpeg)).rejects.toThrow(/Could not reach ChatGPT/);
    expect((await readCredentials(account!.id, { dataDir }))?.refreshToken).toBe("refresh-secret-1");
  });
});

describe("tokens stay out of logs and messages", () => {
  it("across success, refresh, refusal and failure, no token reaches the console or an error message", async () => {
    const logged = captureConsole();
    const messages: string[] = [];
    const note = (error: unknown) => void messages.push(error instanceof Error ? error.message : String(error));

    const ok = await setup(() => sse(completed(label)));
    await ok.ai.readLabel(jpeg);

    // Default logger (console.warn) on the invalid_user path, with a refresh that then fails.
    const dataDir = tempDataDir();
    await saveAccount(dataDir, { expiresAt: new Date(NOW.getTime() + 3600_000).toISOString() });
    const refused = mockFetch({
      [MODELS]: modelList,
      [RESPONSES]: () => json({ error: { code: "subscription_sharing_invalid_user", message: "Bearer access-secret-1 rejected" } }, 401, { "x-request-id": "req_visible" }),
      [TOKEN]: () => json({ error: "invalid_grant", error_description: "refresh-secret-1" }, 400),
    });
    await createChatGptProvider({ dataDir, env: {}, fetch: refused.fetch, now }).readLabel(jpeg).catch(note);

    for (const code of ["subscription_sharing_usage_limit_exceeded", "subscription_sharing_user_not_eligible", "unknown_code"]) {
      const failing = await setup(() => json({ error: { code, message: "token access-secret-1" } }, 400));
      await failing.ai.readLabel(jpeg).catch(note);
    }

    const output = `${logged.text()}\n${messages.join("\n")}`;
    logged.restore();
    expect(output).toContain("req_visible");
    expect(messages).toHaveLength(4);
    // An unknown error's own message is passed on, with the token taken out of it.
    expect(messages.some((m) => m.includes("[removed]"))).toBe(true);
    expect(output).not.toMatch(/access-secret|refresh-secret|id-secret/);
  });
});
