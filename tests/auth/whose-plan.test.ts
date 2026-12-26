// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AiConfigurationError,
  AiSignInRequiredError,
  getAiProvider,
  getHostAiProvider,
  type AiMember,
} from "@/lib/ai";
import { aiFetch } from "@/lib/ai/http";
import { getAccountFromHeaders } from "@/lib/auth";
import { createPairingCode, pairWithCode, syncMembersFromSignIns } from "@/lib/auth/members";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { MODELS, RESPONSES, completed, json, mockFetch, saveAccount, sse, tempDataDir } from "../ai-chatgpt/helpers";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

vi.mock("@/lib/ai/http", async (original) => ({ ...(await original<typeof import("@/lib/ai/http")>()), aiFetch: vi.fn() }));

// Each AI request uses the tokens of the member whose device made it, and never anyone else's.

const jpeg = { data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), mediaType: "image/jpeg" };
const label = JSON.stringify({
  producer: "Hollow Oak",
  name: "Estate Red",
  vintage: 2020,
  appellation: null,
  region: null,
  country: null,
  grapes: [],
  colour: "red",
  style: "still",
});
const FAR_FUTURE = "2099-01-01T00:00:00.000Z";

let temp: TempDatabase;
let dataDir: string;
let mock: ReturnType<typeof mockFetch>;

beforeEach(() => {
  temp = openTempDatabase();
  dataDir = tempDataDir();
  // Only the models list and the Responses endpoint answer; anything else (a token refresh, say) throws.
  mock = mockFetch({
    [MODELS]: () => json({ models: [{ slug: "model-alpha", display_name: "Alpha", visibility: "list" }] }),
    [RESPONSES]: () => sse(completed(label)),
  });
  vi.mocked(aiFetch).mockImplementation(mock.fetch);
});
afterEach(() => {
  temp.cleanup();
});

const env = () => ({ AI_PROVIDER: "chatgpt", DATA_DIR: dataDir });
const bearers = () => [...mock.calls(MODELS), ...mock.calls(RESPONSES)].map((call) => call.headers.authorization);

async function twoSignedIn() {
  const rosa = await saveAccount(dataDir, { sub: "sub-rosa", email: "rosa@example.com", accessToken: "access-rosa", refreshToken: "refresh-rosa", expiresAt: FAR_FUTURE });
  const theo = await saveAccount(dataDir, { sub: "sub-theo", email: "theo@example.com", accessToken: "access-theo", refreshToken: "refresh-theo", expiresAt: FAR_FUTURE });
  return { rosa, theo };
}

/** Pair a device to the member with this name and return who its requests are from, as a route would see it. */
function requestFrom(name: string): AiMember {
  const member = temp.db.all<{ id: number }>(`select id from members where name = '${name}'`)[0];
  const pairing = pairWithCode(temp.db, createPairingCode(temp.db, member.id).code, "iPhone");
  const account = getAccountFromHeaders(new Headers({ cookie: `${SESSION_COOKIE}=${pairing!.token}` }), { db: temp.db });
  return { name: account!.name, accountId: account!.aiAccountId };
}

describe("whose ChatGPT plan a request uses", () => {
  it("is the plan of the member whose device made the request", async () => {
    await twoSignedIn();
    await syncMembersFromSignIns(temp.db, { dataDir });

    await getAiProvider(env(), requestFrom("theo@example.com")).readLabel(jpeg);
    expect(bearers()).toEqual(["Bearer access-theo", "Bearer access-theo"]);

    mock.fn.mockClear();
    await getAiProvider(env(), requestFrom("rosa@example.com")).readLabel(jpeg);
    expect(bearers()).toEqual(["Bearer access-rosa", "Bearer access-rosa"]);
  });

  it("is nobody's when the member has signed out, even though someone else is signed in", async () => {
    const { rosa } = await twoSignedIn();
    await syncMembersFromSignIns(temp.db, { dataDir });
    await saveAccount(dataDir, { sub: rosa.sub, email: rosa.email, accessToken: null, refreshToken: null, expiresAt: null });

    const ai = getAiProvider(env(), requestFrom("rosa@example.com"));
    await expect(ai.readLabel(jpeg)).rejects.toBeInstanceOf(AiSignInRequiredError);
    await expect(ai.recommend([], { description: "Dinner" })).resolves.toEqual({ picks: [] });
    expect(mock.fn).not.toHaveBeenCalled();
  });

  it("is nobody's when the member never signed in", async () => {
    await twoSignedIn();
    const ai = getAiProvider(env(), { name: "Sam", accountId: null });
    expect(ai.name).toBe("chatgpt");
    for (const attempt of [ai.readLabel(jpeg), ai.researchWine({ producer: "Hollow Oak", name: "Estate Red", vintage: 2020, appellation: null, region: null, country: null, grapes: [], colour: null, style: null }), ai.recommend([], { description: "Dinner" })]) {
      const error = await attempt.catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AiSignInRequiredError);
      expect((error as Error).message).toMatch(/^Sam has not signed in with ChatGPT/);
    }
    expect(mock.fn).not.toHaveBeenCalled();
  });

  it("is nobody's when the request names no member, even with exactly one person signed in", async () => {
    await saveAccount(dataDir, { accessToken: "access-only", expiresAt: FAR_FUTURE });
    const error = await getAiProvider(env()).readLabel(jpeg).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiConfigurationError);
    expect((error as Error).message).toMatch(/which household member/);
    expect(mock.fn).not.toHaveBeenCalled();
  });

  it("does not matter to the stub or the API-key provider", async () => {
    expect(getAiProvider({}, { name: "Sam", accountId: null }).name).toBe("stub");
    expect(getAiProvider({ AI_PROVIDER: "openai", OPENAI_API_KEY: "sk-test-not-a-real-key" }, { name: "Sam", accountId: null }).name).toBe("openai");
    await expect(getAiProvider({}, { name: "Sam", accountId: null }).readLabel(jpeg)).resolves.toBeDefined();
    expect(mock.fn).not.toHaveBeenCalled();
  });

  it("on the host, by hand, works for one signed-in person and never picks between two", async () => {
    await saveAccount(dataDir, { sub: "sub-rosa", accessToken: "access-rosa", refreshToken: "refresh-rosa", expiresAt: FAR_FUTURE });
    await getHostAiProvider(env()).readLabel(jpeg);
    expect(bearers()).toEqual(["Bearer access-rosa", "Bearer access-rosa"]);

    mock.fn.mockClear();
    await saveAccount(dataDir, { sub: "sub-theo", accessToken: "access-theo", refreshToken: "refresh-theo", expiresAt: FAR_FUTURE });
    await expect(getHostAiProvider(env()).readLabel(jpeg)).rejects.toThrow(/whose plan/);
    expect(mock.fn).not.toHaveBeenCalled();
    expect(getHostAiProvider({}).name).toBe("stub");
  });
});
