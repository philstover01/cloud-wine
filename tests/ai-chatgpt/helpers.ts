/**
 * Shared pieces for the Sign in with ChatGPT tests. Every request goes to a
 * mock: an address with no handler throws, so nothing can reach the network.
 * Tokens, codes and keys here are made up for the tests.
 */
import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, vi } from "vitest";
import { accountId, writeCredentials, type CredentialRecord } from "@/lib/ai/chatgpt/credentials";

export const ISSUER = "https://auth.openai.com";
export const DISCOVERY = `${ISSUER}/.well-known/openid-configuration`;
export const TOKEN = `${ISSUER}/api/accounts/oauth/token`;
export const JWKS = `${ISSUER}/test-jwks`;
export const REVOKE = `${ISSUER}/test-revoke`;
export const MODELS = "https://api.openai.com/v1/models";
export const RESPONSES = "https://api.openai.com/v1/responses";

export const CLIENT_ID = "oaiapp_test_client";
export const SUB = "user-sub-1";
export const EMAIL = "member@example.com";
export const NOW = new Date("2026-12-01T20:00:00.000Z");
export const now = () => NOW;

const dirs: string[] = [];
export function tempDataDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-siwc-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

export type Handler = (request: { url: URL; init: RequestInit | undefined; form: URLSearchParams }) => Response | Promise<Response>;

/** A fetch that only answers the addresses given. `calls(address)` lists what was sent there. */
export function mockFetch(routes: Record<string, Handler>) {
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const handler = routes[url.origin + url.pathname];
    if (!handler) throw new Error(`Unexpected request to ${url.origin}${url.pathname}`);
    return handler({ url, init, form: new URLSearchParams(typeof init?.body === "string" ? init.body : "") });
  });
  const calls = (address: string) =>
    fn.mock.calls
      .filter(([input]) => {
        const url = new URL(String(input));
        return url.origin + url.pathname === address;
      })
      .map(([, init]) => ({
        init,
        headers: (init?.headers ?? {}) as Record<string, string>,
        form: new URLSearchParams(typeof init?.body === "string" ? init.body : ""),
        json: () => JSON.parse(String(init?.body)) as Record<string, unknown>,
      }));
  return { fetch: fn as unknown as typeof fetch, fn, calls };
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

// One signing key for the whole run: generating RSA keys is slow.
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const KID = "test-key-1";
export const jwk = (key: KeyObject = publicKey, kid = KID) => ({ ...key.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" });

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

export function signIdToken(
  claims: Record<string, unknown>,
  options: { key?: KeyObject; header?: Record<string, unknown> } = {},
): string {
  const signed = `${b64({ alg: "RS256", typ: "JWT", kid: KID, ...options.header })}.${b64(claims)}`;
  const signature = createSign("sha256").update(signed).sign(options.key ?? privateKey).toString("base64url");
  return `${signed}.${signature}`;
}

export const idClaims = (nonce: string, overrides: Record<string, unknown> = {}) => ({
  iss: ISSUER,
  aud: CLIENT_ID,
  sub: SUB,
  email: EMAIL,
  nonce,
  exp: Math.floor(NOW.getTime() / 1000) + 600,
  ...overrides,
});

export const discoveryRoutes = (): Record<string, Handler> => ({
  [DISCOVERY]: () => json({ issuer: ISSUER, jwks_uri: JWKS, revocation_endpoint: REVOKE }),
  [JWKS]: () => json({ keys: [jwk()] }),
});

export const tokenReply = (overrides: Record<string, unknown> = {}) => ({
  access_token: "access-secret-1",
  refresh_token: "refresh-secret-1",
  token_type: "Bearer",
  expires_in: 3600,
  scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
  ...overrides,
});

/** Save a signed-in account directly, as a completed sign-in would have. */
export async function saveAccount(dataDir: string, overrides: Partial<CredentialRecord> = {}): Promise<CredentialRecord> {
  const clientId = overrides.clientId ?? CLIENT_ID;
  const sub = overrides.sub ?? SUB;
  const record: CredentialRecord = {
    version: 1,
    id: accountId(clientId, sub),
    clientId,
    sub,
    email: EMAIL,
    issuer: ISSUER,
    scopes: ["openid", "profile", "email", "offline_access", "resource.invoke", "chatgpt.tokens.use.direct"],
    accessToken: "access-secret-1",
    refreshToken: "refresh-secret-1",
    idToken: "id-secret-1",
    expiresAt: new Date(NOW.getTime() + 3600_000).toISOString(),
    earliestRefreshAt: null,
    savedAt: NOW.toISOString(),
    ...overrides,
  };
  await writeCredentials(record, { dataDir });
  return record;
}

/** A streamed Responses reply made of the given events. */
export function sse(events: Array<Record<string, unknown>>, status = 200): Response {
  const text = events.map((event) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`).join("");
  return new Response(text, { status, headers: { "content-type": "text/event-stream" } });
}

/** The events of a completed answer whose text is `text`. */
export function completed(text: string, annotations: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  const half = Math.ceil(text.length / 2);
  return [
    { type: "response.created", response: { id: "resp_test", status: "in_progress" } },
    { type: "response.output_text.delta", delta: text.slice(0, half) },
    { type: "response.output_text.delta", delta: text.slice(half) },
    {
      type: "response.completed",
      response: {
        id: "resp_test",
        status: "completed",
        error: null,
        output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text, annotations }] }],
      },
    },
  ];
}

/** Everything written to the console during a test, as one string. */
export function captureConsole() {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
  return {
    text: () => spies.flatMap((spy) => spy.mock.calls.flat().map((part) => String(part))).join("\n"),
    restore: () => spies.forEach((spy) => spy.mockRestore()),
  };
}
