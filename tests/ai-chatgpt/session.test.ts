// @vitest-environment node
import { describe, expect, it } from "vitest";
import { AiConfigurationError, AiNotPermittedError, AiSignInRequiredError, AiUnavailableError } from "@/lib/ai";
import { listAccounts, readCredentials } from "@/lib/ai/chatgpt/credentials";
import { readClientRegistration, saveClientRegistration, getOrCreateHostId } from "@/lib/ai/chatgpt/host";
import { TERMINAL_REFRESH_ERRORS } from "@/lib/ai/chatgpt/oauth";
import { getAccessToken, signOut } from "@/lib/ai/chatgpt/session";
import { CLIENT_ID, NOW, REVOKE, TOKEN, captureConsole, discoveryRoutes, json, mockFetch, now, saveAccount, tempDataDir, tokenReply } from "./helpers";

const soon = new Date(NOW.getTime() + 60_000).toISOString();
const rotated = () => json(tokenReply({ access_token: "access-secret-2", refresh_token: "refresh-secret-2", expires_in: 3600 }));

describe("access token", () => {
  it("returns the saved token while it is fresh, without calling OpenAI", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir);
    const mock = mockFetch({});
    expect(await getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })).toBe("access-secret-1");
    expect(mock.fn).not.toHaveBeenCalled();
  });

  it("refreshes when the token is about to expire, replacing token, expiry, scopes and refresh token together", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir, { expiresAt: soon });
    const mock = mockFetch({ [TOKEN]: rotated });
    expect(await getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })).toBe("access-secret-2");
    expect(mock.calls(TOKEN)[0].form.get("refresh_token")).toBe("refresh-secret-1");
    expect(mock.calls(TOKEN)[0].form.get("client_id")).toBe(CLIENT_ID);
    expect(await readCredentials(account.id, { dataDir })).toMatchObject({
      accessToken: "access-secret-2",
      refreshToken: "refresh-secret-2",
      expiresAt: new Date(NOW.getTime() + 3600_000).toISOString(),
      idToken: "id-secret-1",
    });
  });

  it("waits for earliest_refresh_at while the token still works", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir, { expiresAt: soon, earliestRefreshAt: new Date(NOW.getTime() + 30_000).toISOString() });
    const mock = mockFetch({});
    expect(await getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })).toBe("access-secret-1");
  });

  it("serializes a refresh race: many requests at once spend the rotating token exactly once", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir, { expiresAt: soon });
    const seen: string[] = [];
    const mock = mockFetch({
      [TOKEN]: async ({ form }) => {
        const presented = form.get("refresh_token") ?? "";
        // A rotating refresh token works once; a second use is what the queue must prevent.
        if (seen.includes(presented)) return json({ error: "refresh_token_reused" }, 400);
        seen.push(presented);
        await new Promise((resolve) => setTimeout(resolve, 15));
        return rotated();
      },
    });
    const tokens = await Promise.all(Array.from({ length: 6 }, () => getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })));
    expect(new Set(tokens)).toEqual(new Set(["access-secret-2"]));
    expect(mock.calls(TOKEN)).toHaveLength(1);
    expect((await readCredentials(account.id, { dataDir }))?.refreshToken).toBe("refresh-secret-2");
  });

  it("keeps two accounts' refreshes apart and never mixes their tokens", async () => {
    const dataDir = tempDataDir();
    const a = await saveAccount(dataDir, { expiresAt: soon });
    const b = await saveAccount(dataDir, { sub: "user-sub-2", email: "second@example.com", refreshToken: "refresh-secret-b", accessToken: "access-secret-b", expiresAt: soon });
    const mock = mockFetch({
      [TOKEN]: ({ form }) => {
        const suffix = form.get("refresh_token") === "refresh-secret-b" ? "b2" : "a2";
        return json(tokenReply({ access_token: `access-secret-${suffix}`, refresh_token: `refresh-secret-${suffix}` }));
      },
    });
    const [tokenA, tokenB] = await Promise.all([
      getAccessToken(a.id, { dataDir, fetch: mock.fetch, now }),
      getAccessToken(b.id, { dataDir, fetch: mock.fetch, now }),
    ]);
    expect([tokenA, tokenB]).toEqual(["access-secret-a2", "access-secret-b2"]);
  });

  it.each([...TERMINAL_REFRESH_ERRORS])("on %s clears the tokens, keeps the account, and asks for sign-in again", async (code) => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir, { expiresAt: soon });
    const mock = mockFetch({ [TOKEN]: () => json({ error: code }, 400) });
    const error = await getAccessToken(account.id, { dataDir, fetch: mock.fetch, now }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiSignInRequiredError);
    expect((error as Error).message).toContain("npm run signin");
    expect(await readCredentials(account.id, { dataDir })).toMatchObject({
      clientId: CLIENT_ID,
      sub: "user-sub-1",
      email: "member@example.com",
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
    expect((await listAccounts({ dataDir }))[0]).toMatchObject({ signedIn: false });
    // Further requests do not go back to the token endpoint.
    await expect(getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })).rejects.toBeInstanceOf(AiSignInRequiredError);
    expect(mock.calls(TOKEN)).toHaveLength(1);
  });

  it("never deletes credentials for a network failure or a server error", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir, { expiresAt: soon });
    for (const respond of [() => { throw new TypeError("fetch failed"); }, () => new Response("down", { status: 503 })]) {
      const mock = mockFetch({ [TOKEN]: respond });
      await expect(getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })).rejects.toBeInstanceOf(AiUnavailableError);
      expect(await readCredentials(account.id, { dataDir })).toMatchObject({ refreshToken: "refresh-secret-1", accessToken: "access-secret-1" });
    }
  });

  it("treats invalid_client as a configuration problem and keeps the credentials", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir, { expiresAt: soon });
    const mock = mockFetch({ [TOKEN]: () => json({ error: "invalid_client" }, 401) });
    await expect(getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })).rejects.toBeInstanceOf(AiConfigurationError);
    expect((await readCredentials(account.id, { dataDir }))?.refreshToken).toBe("refresh-secret-1");
  });

  it("refuses plan requests for a sign-in without chatgpt.tokens.use.direct, and keeps the sign-in", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir, { scopes: ["openid", "profile", "email", "offline_access"] });
    const mock = mockFetch({});
    const error = await getAccessToken(account.id, { dataDir, fetch: mock.fetch, now }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiNotPermittedError);
    expect((error as Error).message).toMatch(/plan usage/);
    expect((await listAccounts({ dataDir }))[0]).toMatchObject({ signedIn: true, planUsage: false });
  });

  it("says to sign in when the account is unknown", async () => {
    const dataDir = tempDataDir();
    await expect(getAccessToken("0".repeat(32), { dataDir, now })).rejects.toBeInstanceOf(AiSignInRequiredError);
    await expect(getAccessToken("../../etc/passwd", { dataDir, now })).rejects.toBeInstanceOf(AiSignInRequiredError);
  });

  it("forces a refresh for a token the API refused, unless a newer one is already saved", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir);
    const mock = mockFetch({ [TOKEN]: rotated });
    expect(await getAccessToken(account.id, { dataDir, fetch: mock.fetch, now, rejectedToken: "access-secret-1" })).toBe("access-secret-2");
    expect(await getAccessToken(account.id, { dataDir, fetch: mock.fetch, now, rejectedToken: "access-secret-1" })).toBe("access-secret-2");
    expect(mock.calls(TOKEN)).toHaveLength(1);
  });

  it("never logs a token", async () => {
    const dataDir = tempDataDir();
    const logged = captureConsole();
    const account = await saveAccount(dataDir, { expiresAt: soon });
    await getAccessToken(account.id, { dataDir, fetch: mockFetch({ [TOKEN]: rotated }).fetch, now });
    const failing = mockFetch({ [TOKEN]: () => json({ error: "invalid_grant", error_description: "refresh-secret-2" }, 400) });
    const error = await getAccessToken(account.id, { dataDir, fetch: failing.fetch, now: () => new Date(NOW.getTime() + 3590_000) }).catch((e: unknown) => e);
    const output = `${logged.text()}\n${(error as Error).message}`;
    logged.restore();
    expect(output).not.toMatch(/secret/);
  });
});

describe("sign-out", () => {
  it("revokes the refresh token, clears the tokens, and keeps the account mapping, client ID and host ID", async () => {
    const dataDir = tempDataDir();
    const hostId = await getOrCreateHostId({ dataDir });
    await saveClientRegistration(CLIENT_ID, { dataDir });
    const account = await saveAccount(dataDir);
    const mock = mockFetch({ ...discoveryRoutes(), [REVOKE]: () => new Response(null, { status: 200 }) });

    const result = await signOut(account.id, { dataDir, fetch: mock.fetch, now });
    expect(result).toMatchObject({ revoked: true, account: { signedIn: false, email: "member@example.com" } });
    expect(Object.fromEntries(mock.calls(REVOKE)[0].form)).toEqual({ token: "refresh-secret-1", token_type_hint: "refresh_token", client_id: CLIENT_ID });
    expect(await readCredentials(account.id, { dataDir })).toMatchObject({
      clientId: CLIENT_ID,
      sub: "user-sub-1",
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
    expect(await getOrCreateHostId({ dataDir })).toBe(hostId);
    expect((await readClientRegistration({ dataDir }))?.clientId).toBe(CLIENT_ID);
    // Requests for the account stop.
    await expect(getAccessToken(account.id, { dataDir, fetch: mock.fetch, now })).rejects.toBeInstanceOf(AiSignInRequiredError);
  });

  it("clears locally even when revocation cannot be confirmed, and says so", async () => {
    const dataDir = tempDataDir();
    const account = await saveAccount(dataDir);
    const mock = mockFetch({ ...discoveryRoutes(), [REVOKE]: () => { throw new TypeError("fetch failed"); } });
    const result = await signOut(account.id, { dataDir, fetch: mock.fetch, now, sleep: async () => undefined });
    expect(result?.revoked).toBe(false);
    expect(mock.calls(REVOKE)).toHaveLength(3);
    expect((await readCredentials(account.id, { dataDir }))?.refreshToken).toBeNull();
  });

  it("leaves other accounts signed in, and returns null for an unknown one", async () => {
    const dataDir = tempDataDir();
    const a = await saveAccount(dataDir);
    const b = await saveAccount(dataDir, { sub: "user-sub-2", refreshToken: "refresh-secret-b" });
    const mock = mockFetch({ ...discoveryRoutes(), [REVOKE]: () => new Response(null, { status: 200 }) });
    await signOut(a.id, { dataDir, fetch: mock.fetch, now });
    expect((await readCredentials(b.id, { dataDir }))?.refreshToken).toBe("refresh-secret-b");
    expect(await signOut("f".repeat(32), { dataDir, fetch: mock.fetch, now })).toBeNull();
  });
});
