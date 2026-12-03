// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getOrCreateHostId, readClientRegistration, saveClientRegistration } from "@/lib/ai/chatgpt/host";
import { IdTokenError, validateIdToken } from "@/lib/ai/chatgpt/idToken";
import {
  OAuthError,
  SignInError,
  buildAuthorizeUrl,
  createPkce,
  exchangeCode,
  fetchDiscovery,
  parseCallback,
  refreshTokens,
  resolveClientId,
  revokeRefreshToken,
} from "@/lib/ai/chatgpt/oauth";
import { createHash, generateKeyPairSync } from "node:crypto";
import {
  CLIENT_ID,
  DISCOVERY,
  ISSUER,
  JWKS,
  NOW,
  REVOKE,
  TOKEN,
  discoveryRoutes,
  idClaims,
  json,
  jwk,
  mockFetch,
  signIdToken,
  tempDataDir,
  tokenReply,
} from "./helpers";

describe("host ID", () => {
  it("is created once as urn:uuid:<v4>, owner-only, and reused forever", async () => {
    const dataDir = tempDataDir();
    const first = await getOrCreateHostId({ dataDir });
    expect(first).toMatch(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await getOrCreateHostId({ dataDir })).toBe(first);
    const file = path.join(dataDir, "siwc", "host-id");
    expect(fs.readFileSync(file, "utf8").trim()).toBe(first);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it("gives every caller the same ID when several start at once", async () => {
    const dataDir = tempDataDir();
    const ids = await Promise.all(Array.from({ length: 8 }, () => getOrCreateHostId({ dataDir })));
    expect(new Set(ids).size).toBe(1);
  });

  it("refuses to replace a damaged host ID", async () => {
    const dataDir = tempDataDir();
    fs.mkdirSync(path.join(dataDir, "siwc"), { recursive: true });
    fs.writeFileSync(path.join(dataDir, "siwc", "host-id"), "someone@example.com\n");
    await expect(getOrCreateHostId({ dataDir })).rejects.toThrow(/not a urn:uuid/);
  });
});

describe("client registration", () => {
  it("is empty before the first sign-in, then kept and never replaced by another", async () => {
    const dataDir = tempDataDir();
    expect(await readClientRegistration({ dataDir })).toBeNull();
    await saveClientRegistration(CLIENT_ID, { dataDir });
    expect((await readClientRegistration({ dataDir }))?.clientId).toBe(CLIENT_ID);
    await expect(saveClientRegistration("oaiapp_other", { dataDir })).rejects.toThrow(/different client ID/);
    await expect(saveClientRegistration("dynamic_agent_client", { dataDir })).rejects.toThrow();
    expect((await readClientRegistration({ dataDir }))?.clientId).toBe(CLIENT_ID);
  });
});

describe("authorize URL", () => {
  const base = {
    hostId: "urn:uuid:0b9f6f0e-6f0e-4b9f-8f0e-0b9f6f0e6f0e",
    redirectUri: "http://127.0.0.1:1455/auth/callback",
    state: "state-1",
    nonce: "nonce-1",
    codeChallenge: "challenge-1",
  };

  it("registers dynamically on the first sign-in", () => {
    const url = new URL(buildAuthorizeUrl({ ...base, clientId: null }));
    expect(url.origin + url.pathname).toBe("https://auth.openai.com/api/accounts/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "dynamic_agent_client",
      agent_name_hint: "Cloud Wine",
      ext_agent_host_id: base.hostId,
      response_type: "code",
      redirect_uri: "http://127.0.0.1:1455/auth/callback",
      scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
      resource: "https://api.openai.com/v1",
      state: "state-1",
      nonce: "nonce-1",
      code_challenge: "challenge-1",
      code_challenge_method: "S256",
    });
  });

  it("reuses the issued client ID afterwards, without the name hint", () => {
    const query = new URL(buildAuthorizeUrl({ ...base, clientId: CLIENT_ID, loginHint: "member@example.com" })).searchParams;
    expect(query.get("client_id")).toBe(CLIENT_ID);
    expect(query.has("agent_name_hint")).toBe(false);
    expect(query.get("login_hint")).toBe("member@example.com");
    expect(query.get("ext_agent_host_id")).toBe(base.hostId);
    expect(query.has("id_token_hint")).toBe(false);
  });

  it("makes an S256 challenge from the verifier, without padding", () => {
    const { verifier, challenge } = createPkce();
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    expect(challenge).not.toContain("=");
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(createPkce().verifier).not.toBe(verifier);
  });
});

describe("callback", () => {
  const query = (values: Record<string, string>) => new URLSearchParams(values);
  const reason = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      return error instanceof SignInError ? error.reason : error;
    }
    return "no error";
  };

  it("returns the code, issued client ID and scope", () => {
    expect(parseCallback(query({ state: "s", code: "c", client_id: CLIENT_ID, scope: "openid" }), "s")).toEqual({
      code: "c",
      clientId: CLIENT_ID,
      scope: "openid",
    });
  });

  it("checks state before anything else", () => {
    expect(reason(() => parseCallback(query({ state: "other", code: "c" }), "s"))).toBe("state_mismatch");
    expect(reason(() => parseCallback(query({ code: "c" }), "s"))).toBe("state_mismatch");
    expect(reason(() => parseCallback(query({ state: "other", error: "access_denied" }), "s"))).toBe("state_mismatch");
  });

  it("stops on access_denied and other errors, and on a missing code", () => {
    expect(reason(() => parseCallback(query({ state: "s", error: "access_denied" }), "s"))).toBe("access_denied");
    expect(reason(() => parseCallback(query({ state: "s", error: "server_error" }), "s"))).toBe("callback_error");
    expect(reason(() => parseCallback(query({ state: "s" }), "s"))).toBe("missing_code");
  });

  it("requires an issued client ID on first registration, and never accepts a different one later", () => {
    expect(resolveClientId(null, CLIENT_ID)).toBe(CLIENT_ID);
    expect(reason(() => resolveClientId(null, null))).toBe("missing_client_id");
    expect(reason(() => resolveClientId(null, "dynamic_agent_client"))).toBe("missing_client_id");
    expect(resolveClientId(CLIENT_ID, null)).toBe(CLIENT_ID);
    expect(resolveClientId(CLIENT_ID, CLIENT_ID)).toBe(CLIENT_ID);
    expect(reason(() => resolveClientId(CLIENT_ID, "oaiapp_other"))).toBe("client_id_changed");
  });
});

describe("token endpoint", () => {
  it("exchanges the code form-encoded with the issued client ID, verifier, same redirect URI and resource", async () => {
    const mock = mockFetch({ [TOKEN]: () => json(tokenReply({ id_token: "id", earliest_refresh_at: 1796160000 })) });
    const tokens = await exchangeCode(mock.fetch, {
      clientId: CLIENT_ID,
      code: "code-1",
      codeVerifier: "verifier-1",
      redirectUri: "http://127.0.0.1:1455/auth/callback",
    });
    const [call] = mock.calls(TOKEN);
    expect(call.init?.method).toBe("POST");
    expect(call.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(call.form)).toEqual({
      grant_type: "authorization_code",
      client_id: CLIENT_ID,
      code: "code-1",
      code_verifier: "verifier-1",
      redirect_uri: "http://127.0.0.1:1455/auth/callback",
      resource: "https://api.openai.com/v1",
    });
    expect(tokens).toMatchObject({ accessToken: "access-secret-1", refreshToken: "refresh-secret-1", idToken: "id", expiresIn: 3600 });
    expect(tokens.scopes).toContain("chatgpt.tokens.use.direct");
    expect(tokens.earliestRefreshAt?.toISOString()).toBe(new Date(1796160000 * 1000).toISOString());
  });

  it("refreshes with the issued client ID and resource, and omits scope", async () => {
    const mock = mockFetch({ [TOKEN]: () => json(tokenReply({ refresh_token: "refresh-secret-2" })) });
    const tokens = await refreshTokens(mock.fetch, CLIENT_ID, "refresh-secret-1");
    expect(Object.fromEntries(mock.calls(TOKEN)[0].form)).toEqual({
      grant_type: "refresh_token",
      client_id: CLIENT_ID,
      refresh_token: "refresh-secret-1",
      resource: "https://api.openai.com/v1",
    });
    expect(tokens.refreshToken).toBe("refresh-secret-2");
  });

  it("never uses the dynamic client ID for a token request", () => {
    const mock = mockFetch({});
    expect(() => refreshTokens(mock.fetch, "dynamic_agent_client", "r")).toThrow();
    expect(() => exchangeCode(mock.fetch, { clientId: "dynamic_agent_client", code: "c", codeVerifier: "v", redirectUri: "u" })).toThrow();
    expect(mock.fn).not.toHaveBeenCalled();
  });

  it("reports the error code, and tells terminal from temporary, without echoing the token", async () => {
    const refused = mockFetch({ [TOKEN]: () => json({ error: "invalid_grant", error_description: "refresh-secret-1 is spent" }, 400) });
    const error = await refreshTokens(refused.fetch, CLIENT_ID, "refresh-secret-1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OAuthError);
    expect(error).toMatchObject({ code: "invalid_grant", status: 400, terminal: true, temporary: false });
    expect((error as Error).message).not.toContain("refresh-secret-1");

    const nested = mockFetch({ [TOKEN]: () => json({ error: { code: "refresh_token_reused" } }, 401) });
    expect(await refreshTokens(nested.fetch, CLIENT_ID, "r").catch((e: unknown) => e)).toMatchObject({ terminal: true });

    const down = mockFetch({ [TOKEN]: () => new Response("busy", { status: 503 }) });
    expect(await refreshTokens(down.fetch, CLIENT_ID, "r").catch((e: unknown) => e)).toMatchObject({ terminal: false, temporary: true });

    const offline = mockFetch({ [TOKEN]: () => { throw new TypeError("fetch failed"); } });
    expect(await refreshTokens(offline.fetch, CLIENT_ID, "r").catch((e: unknown) => e)).toMatchObject({ status: null, temporary: true });

    const empty = mockFetch({ [TOKEN]: () => json({ access_token: "a" }) });
    await expect(refreshTokens(empty.fetch, CLIENT_ID, "r")).rejects.toThrow(/missing its tokens/);
  });
});

describe("discovery and revocation", () => {
  it("reads jwks_uri and revocation_endpoint from the discovery document", async () => {
    const mock = mockFetch(discoveryRoutes());
    expect(await fetchDiscovery(mock.fetch)).toEqual({ jwksUri: JWKS, revocationEndpoint: REVOKE });
  });

  it("refuses a discovery document from another issuer or with non-HTTPS addresses", async () => {
    const wrongIssuer = mockFetch({ [DISCOVERY]: () => json({ issuer: "https://example.com", jwks_uri: JWKS, revocation_endpoint: REVOKE }) });
    await expect(fetchDiscovery(wrongIssuer.fetch)).rejects.toThrow(OAuthError);
    const plainHttp = mockFetch({ [DISCOVERY]: () => json({ issuer: ISSUER, jwks_uri: "http://auth.openai.com/keys", revocation_endpoint: REVOKE }) });
    await expect(fetchDiscovery(plainHttp.fetch)).rejects.toThrow(OAuthError);
  });

  it("revokes the refresh token at the discovered endpoint", async () => {
    const mock = mockFetch({ ...discoveryRoutes(), [REVOKE]: () => new Response(null, { status: 200 }) });
    expect(await revokeRefreshToken(mock.fetch, CLIENT_ID, "refresh-secret-1")).toBe(true);
    expect(Object.fromEntries(mock.calls(REVOKE)[0].form)).toEqual({
      token: "refresh-secret-1",
      token_type_hint: "refresh_token",
      client_id: CLIENT_ID,
    });
  });

  it("retries network errors and 5xx with backoff, then reports it unconfirmed", async () => {
    let attempts = 0;
    const flaky = mockFetch({
      ...discoveryRoutes(),
      [REVOKE]: () => {
        attempts += 1;
        if (attempts === 1) throw new TypeError("fetch failed");
        if (attempts === 2) return new Response(null, { status: 502 });
        return new Response(null, { status: 200 });
      },
    });
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    expect(await revokeRefreshToken(flaky.fetch, CLIENT_ID, "r", { sleep })).toBe(true);
    expect(waits).toEqual([500, 1000]);

    const down = mockFetch({ ...discoveryRoutes(), [REVOKE]: () => new Response(null, { status: 503 }) });
    expect(await revokeRefreshToken(down.fetch, CLIENT_ID, "r", { sleep })).toBe(false);
    expect(down.calls(REVOKE)).toHaveLength(3);

    const refused = mockFetch({ ...discoveryRoutes(), [REVOKE]: () => new Response(null, { status: 400 }) });
    expect(await revokeRefreshToken(refused.fetch, CLIENT_ID, "r", { sleep })).toBe(false);
    expect(refused.calls(REVOKE)).toHaveLength(1);
  });
});

describe("ID token", () => {
  const expected = { audience: CLIENT_ID, nonce: "nonce-1", now: NOW, keys: [jwk()] };

  it("accepts a token signed by the issuer's key, and returns sub and email", () => {
    expect(validateIdToken(signIdToken(idClaims("nonce-1")), expected)).toEqual({ sub: "user-sub-1", email: "member@example.com" });
    expect(validateIdToken(signIdToken(idClaims("nonce-1", { aud: ["other", CLIENT_ID] })), expected).sub).toBe("user-sub-1");
  });

  it.each([
    ["issuer", { iss: "https://example.com" }, /issuer/],
    ["audience", { aud: "oaiapp_other" }, /different app/],
    ["expiry", { exp: Math.floor(NOW.getTime() / 1000) - 3600 }, /expired/],
    ["nonce", { nonce: "another-attempt" }, /sign-in attempt/],
    ["sub", { sub: "" }, /who signed in/],
  ])("rejects a wrong %s", (_name, overrides, message) => {
    expect(() => validateIdToken(signIdToken(idClaims("nonce-1", overrides)), expected)).toThrow(message);
  });

  it("rejects a signature from another key, a tampered payload, and unsigned or HMAC tokens", () => {
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
    expect(() => validateIdToken(signIdToken(idClaims("nonce-1"), { key: other.privateKey }), expected)).toThrow(/signature/);

    const [header, , signature] = signIdToken(idClaims("nonce-1")).split(".");
    const forged = Buffer.from(JSON.stringify(idClaims("nonce-1", { sub: "someone-else" }))).toString("base64url");
    expect(() => validateIdToken(`${header}.${forged}.${signature}`, expected)).toThrow(/signature/);

    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned = `${b64({ alg: "none" })}.${b64(idClaims("nonce-1"))}.x`;
    expect(() => validateIdToken(unsigned, expected)).toThrow(IdTokenError);
    expect(() => validateIdToken(signIdToken(idClaims("nonce-1"), { header: { alg: "HS256" } }), expected)).toThrow(/not accepted/);
    expect(() => validateIdToken("not-a-jwt", expected)).toThrow(IdTokenError);
  });

  it("rejects a token whose key ID is not in the issuer's keys", () => {
    expect(() => validateIdToken(signIdToken(idClaims("nonce-1"), { header: { kid: "unknown" } }), expected)).toThrow(/signature/);
  });
});
