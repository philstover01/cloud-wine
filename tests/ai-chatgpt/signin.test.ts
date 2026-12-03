// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listAccounts, readCredentials } from "@/lib/ai/chatgpt/credentials";
import { getOrCreateHostId, readClientRegistration } from "@/lib/ai/chatgpt/host";
import { SignInError } from "@/lib/ai/chatgpt/oauth";
import { beginSignIn, resultPage, startLoopbackSignIn } from "@/lib/ai/chatgpt/signin";
import {
  CLIENT_ID,
  EMAIL,
  JWKS,
  TOKEN,
  captureConsole,
  discoveryRoutes,
  idClaims,
  json,
  mockFetch,
  now,
  signIdToken,
  tempDataDir,
  tokenReply,
  type Handler,
} from "./helpers";

const REDIRECT = "http://127.0.0.1:1455/auth/callback";

/** The token endpoint of a server that issues an ID token for whatever nonce the authorize URL carried. */
function server(nonceOf: () => string, overrides: { token?: Handler; claims?: Record<string, unknown>; reply?: Record<string, unknown> } = {}) {
  return mockFetch({
    ...discoveryRoutes(),
    [TOKEN]:
      overrides.token ??
      (() => json(tokenReply({ id_token: signIdToken(idClaims(nonceOf(), overrides.claims)), ...overrides.reply }))),
  });
}

const param = (authorizeUrl: string, name: string) => new URL(authorizeUrl).searchParams.get(name) ?? "";
const callback = (authorizeUrl: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({ state: param(authorizeUrl, "state"), code: "auth-code-secret", client_id: CLIENT_ID, ...extra });

const reasonOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => "no error",
    (error: unknown) => (error instanceof SignInError ? error.reason : error),
  );

describe("first sign-in", () => {
  it("registers, exchanges the code, validates the ID token and stores owner-only credentials", async () => {
    const dataDir = tempDataDir();
    let url = "";
    const mock = server(() => param(url, "nonce"));
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });
    url = pending.authorizeUrl;

    // The host ID exists before the authorize URL does, and is the one sent.
    expect(param(url, "ext_agent_host_id")).toBe(await getOrCreateHostId({ dataDir }));
    expect(param(url, "client_id")).toBe("dynamic_agent_client");
    expect(param(url, "agent_name_hint")).toBe("Cloud Wine");
    expect(param(url, "redirect_uri")).toBe(REDIRECT);

    const result = await pending.complete(callback(url));
    expect(result.registered).toBe(true);
    expect(result.account).toMatchObject({ email: EMAIL, signedIn: true, planUsage: true });

    // The exchange used the issued client ID, the verifier behind the challenge, and the same redirect URI.
    const form = mock.calls(TOKEN)[0].form;
    expect(form.get("client_id")).toBe(CLIENT_ID);
    expect(form.get("code")).toBe("auth-code-secret");
    expect(form.get("redirect_uri")).toBe(REDIRECT);
    expect(form.get("code_verifier")).toBeTruthy();
    expect(mock.calls(JWKS)).toHaveLength(1);

    expect((await readClientRegistration({ dataDir }))?.clientId).toBe(CLIENT_ID);
    const file = path.join(dataDir, "credentials", `${result.account.id}.json`);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(saved).toMatchObject({
      clientId: CLIENT_ID,
      sub: "user-sub-1",
      email: EMAIL,
      issuer: "https://auth.openai.com",
      accessToken: "access-secret-1",
      refreshToken: "refresh-secret-1",
      expiresAt: new Date(now().getTime() + 3600_000).toISOString(),
      savedAt: now().toISOString(),
    });
    // Written atomically: no temporary file is left beside it.
    expect(fs.readdirSync(path.dirname(file))).toEqual([`${result.account.id}.json`]);
  });

  it("keeps the sign-in but marks plan usage off when chatgpt.tokens.use.direct was not granted", async () => {
    const dataDir = tempDataDir();
    let url = "";
    const mock = server(() => param(url, "nonce"), { reply: { scope: "openid profile email offline_access" } });
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });
    url = pending.authorizeUrl;
    const result = await pending.complete(callback(url));
    expect(result.account).toMatchObject({ signedIn: true, planUsage: false });
    expect(await listAccounts({ dataDir })).toHaveLength(1);
  });

  it("stops on access_denied, a wrong state, or no issued client ID, without calling the token endpoint", async () => {
    const dataDir = tempDataDir();
    const mock = server(() => "");
    const begin = () => beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });

    let pending = await begin();
    const state = param(pending.authorizeUrl, "state");
    expect(await reasonOf(pending.complete(new URLSearchParams({ state, error: "access_denied" })))).toBe("access_denied");

    pending = await begin();
    expect(await reasonOf(pending.complete(new URLSearchParams({ state: "forged", code: "c", client_id: CLIENT_ID })))).toBe("state_mismatch");

    pending = await begin();
    expect(await reasonOf(pending.complete(new URLSearchParams({ state: param(pending.authorizeUrl, "state"), code: "c" })))).toBe("missing_client_id");

    expect(mock.calls(TOKEN)).toHaveLength(0);
    expect(await readClientRegistration({ dataDir })).toBeNull();
    expect(await listAccounts({ dataDir })).toEqual([]);
  });

  it("on invalid_grant discards the code and restarts with the retained issued client ID", async () => {
    const dataDir = tempDataDir();
    const refused = server(() => "", { token: () => json({ error: "invalid_grant" }, 400) });
    const first = await beginSignIn(REDIRECT, { dataDir, fetch: refused.fetch, now });
    expect(await reasonOf(first.complete(callback(first.authorizeUrl)))).toBe("code_rejected");
    expect(await listAccounts({ dataDir })).toEqual([]);
    // The spent attempt cannot be replayed.
    expect(await reasonOf(first.complete(callback(first.authorizeUrl)))).toBe("code_rejected");
    expect(refused.calls(TOKEN)).toHaveLength(1);

    let url = "";
    const mock = server(() => param(url, "nonce"));
    const second = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });
    url = second.authorizeUrl;
    expect(param(url, "client_id")).toBe(CLIENT_ID);
    expect(new URL(url).searchParams.has("agent_name_hint")).toBe(false);
    expect(param(url, "state")).not.toBe(param(first.authorizeUrl, "state"));
    expect(param(url, "nonce")).not.toBe(param(first.authorizeUrl, "nonce"));
    expect(param(url, "code_challenge")).not.toBe(param(first.authorizeUrl, "code_challenge"));
    // A later callback may omit client_id.
    const result = await second.complete(new URLSearchParams({ state: param(url, "state"), code: "c2" }));
    expect(result).toMatchObject({ registered: false, account: { signedIn: true } });
  });

  it.each([
    ["nonce from another attempt", { nonce: "stale" }],
    ["another app's audience", { aud: "oaiapp_other" }],
    ["an expired token", { exp: 1 }],
  ])("saves nothing when the ID token has %s", async (_name, claims) => {
    const dataDir = tempDataDir();
    let url = "";
    const mock = server(() => param(url, "nonce"), { claims });
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });
    url = pending.authorizeUrl;
    expect(await reasonOf(pending.complete(callback(url)))).toBe("id_token");
    expect(await listAccounts({ dataDir })).toEqual([]);
  });
});

describe("signing in again", () => {
  async function signedIn(dataDir: string) {
    let url = "";
    const mock = server(() => param(url, "nonce"));
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });
    url = pending.authorizeUrl;
    return (await pending.complete(callback(url))).account;
  }

  it("uses the saved client ID and the same host ID, and replaces the tokens of the same person", async () => {
    const dataDir = tempDataDir();
    const account = await signedIn(dataDir);
    const hostId = await getOrCreateHostId({ dataDir });

    let url = "";
    const mock = server(() => param(url, "nonce"), { reply: { access_token: "access-secret-2", refresh_token: "refresh-secret-2" } });
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now, accountId: account.id });
    url = pending.authorizeUrl;
    expect(param(url, "client_id")).toBe(CLIENT_ID);
    expect(param(url, "ext_agent_host_id")).toBe(hostId);
    expect(param(url, "login_hint")).toBe(EMAIL);
    expect(new URL(url).searchParams.has("agent_name_hint")).toBe(false);

    await pending.complete(callback(url));
    expect(await readCredentials(account.id, { dataDir })).toMatchObject({ accessToken: "access-secret-2", refreshToken: "refresh-secret-2" });
    expect(await listAccounts({ dataDir })).toHaveLength(1);
  });

  it("rejects a callback that returns a different client ID", async () => {
    const dataDir = tempDataDir();
    await signedIn(dataDir);
    const mock = server(() => "");
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });
    expect(await reasonOf(pending.complete(callback(pending.authorizeUrl, { client_id: "oaiapp_other" })))).toBe("client_id_changed");
    expect(mock.calls(TOKEN)).toHaveLength(0);
  });

  it("leaves the selected account untouched when a different person signs in", async () => {
    const dataDir = tempDataDir();
    const account = await signedIn(dataDir);
    let url = "";
    const mock = server(() => param(url, "nonce"), {
      claims: { sub: "someone-else", email: "other@example.com" },
      reply: { access_token: "access-secret-other", refresh_token: "refresh-secret-other" },
    });
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now, accountId: account.id });
    url = pending.authorizeUrl;
    expect(await reasonOf(pending.complete(callback(url)))).toBe("wrong_account");
    expect(await readCredentials(account.id, { dataDir })).toMatchObject({ accessToken: "access-secret-1", email: EMAIL });
    expect(await listAccounts({ dataDir })).toHaveLength(1);
  });

  it("gives a second household member their own credential file under the same client ID", async () => {
    const dataDir = tempDataDir();
    await signedIn(dataDir);
    let url = "";
    const mock = server(() => param(url, "nonce"), {
      claims: { sub: "user-sub-2", email: "second@example.com" },
      reply: { access_token: "access-secret-b", refresh_token: "refresh-secret-b" },
    });
    const pending = await beginSignIn(REDIRECT, { dataDir, fetch: mock.fetch, now });
    url = pending.authorizeUrl;
    await pending.complete(callback(url));
    const accounts = await listAccounts({ dataDir });
    expect(accounts.map((a) => a.email).sort()).toEqual(["member@example.com", "second@example.com"]);
    expect(fs.readdirSync(path.join(dataDir, "credentials"))).toHaveLength(2);
  });
});

/** A plain HTTP GET to the loopback listener (this machine only; not the network). */
function get(url: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, { headers }, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (body += chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
      })
      .on("error", reject);
  });
}

describe("loopback listener", () => {
  it("listens on 127.0.0.1 before handing out the URL, completes the sign-in, then stops", async () => {
    const dataDir = tempDataDir();
    const logged = captureConsole();
    let url = "";
    const mock = server(() => param(url, "nonce"));
    const started = await startLoopbackSignIn({ dataDir, fetch: mock.fetch, now, port: 0, returnTo: "http://127.0.0.1:3000/host/signin" });
    url = started.authorizeUrl;
    expect(started.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(param(url, "redirect_uri")).toBe(started.redirectUri);

    // Other paths and a reply with the wrong state do not end the wait.
    expect((await get(started.redirectUri.replace("/auth/callback", "/"))).status).toBe(404);
    expect((await get(`${started.redirectUri}?state=forged&code=x`)).status).toBe(400);

    const page = await get(`${started.redirectUri}?${callback(url)}`);
    expect(page.status).toBe(200);
    expect(page.body).toContain("Signed in");
    expect(page.body).toContain("http://127.0.0.1:3000/host/signin");
    expect((await started.result).account.email).toBe(EMAIL);
    expect(mock.calls(TOKEN)[0].form.get("redirect_uri")).toBe(started.redirectUri);

    await expect(get(started.redirectUri)).rejects.toThrow();

    // Nothing secret reached the console or the page.
    const output = `${logged.text()}\n${page.body}`;
    logged.restore();
    for (const secret of ["access-secret-1", "refresh-secret-1", "auth-code-secret", mock.calls(TOKEN)[0].form.get("code_verifier") ?? "?"]) {
      expect(output).not.toContain(secret);
    }
  });

  it("shows why a sign-in failed and reports it to the caller", async () => {
    const dataDir = tempDataDir();
    const started = await startLoopbackSignIn({ dataDir, fetch: server(() => "").fetch, now, port: 0 });
    const outcome = reasonOf(started.result);
    const state = param(started.authorizeUrl, "state");
    const page = await get(`${started.redirectUri}?state=${state}&error=access_denied`);
    expect(page.status).toBe(400);
    expect(page.body).toContain("cancelled in ChatGPT");
    expect(await outcome).toBe("access_denied");
  });

  it("gives up after the timeout, and can be cancelled", async () => {
    const dataDir = tempDataDir();
    const timed = await startLoopbackSignIn({ dataDir, fetch: server(() => "").fetch, now, port: 0, timeoutMs: 20 });
    expect(await reasonOf(timed.result)).toBe("timeout");
    const cancelled = await startLoopbackSignIn({ dataDir, fetch: server(() => "").fetch, now, port: 0 });
    cancelled.cancel();
    expect(await reasonOf(cancelled.result)).toBe("cancelled");
  });

  it("escapes what it shows on the result page", () => {
    const page = resultPage("Signed in", `Hello <script>alert(1)</script>`, 'http://127.0.0.1:3000/"><script>');
    expect(page).not.toContain("<script>");
  });
});
