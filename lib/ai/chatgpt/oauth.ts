/**
 * The OAuth 2.0 / OpenID Connect requests of Sign in with ChatGPT: the
 * authorize URL, the callback, and the token and revocation endpoints.
 * A public client with PKCE: there is no client secret anywhere.
 *
 * Nothing here logs. Error messages carry codes and statuses only, never a
 * token, a code or a verifier.
 */
import { createHash, randomBytes } from "node:crypto";
import type { AiFetch } from "../http";
import {
  AGENT_NAME_HINT,
  AUTHORIZE_URL,
  DISCOVERY_URL,
  DYNAMIC_CLIENT_ID,
  ISSUER,
  RESOURCE,
  SCOPES,
  TOKEN_URL,
} from "./constants";

/** How requests are sent: `aiFetch`, or a stand-in in tests. */
export type FetchLike = AiFetch;

const REQUEST_TIMEOUT_MS = 30_000;

/** Refresh errors that mean "sign in again on the host". */
export const TERMINAL_REFRESH_ERRORS = [
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
] as const;

/** An error from the authorization server, or a failure to reach it. */
export class OAuthError extends Error {
  constructor(
    message: string,
    /** The server's error code ("invalid_grant"…), or null for a network failure or an unreadable reply. */
    readonly code: string | null,
    /** HTTP status, or null when the server was not reached. */
    readonly status: number | null,
  ) {
    super(message);
    this.name = "OAuthError";
  }

  /** The refresh token is no longer usable: sign in again. */
  get terminal(): boolean {
    return this.code !== null && (TERMINAL_REFRESH_ERRORS as readonly string[]).includes(this.code);
  }

  /** A network failure or a 5xx: nothing is known about the credentials, so keep them. */
  get temporary(): boolean {
    return this.status === null || this.status >= 500 || this.status === 429;
  }
}

const base64url = (bytes: Buffer) => bytes.toString("base64url");

export type Pkce = { verifier: string; challenge: string };

export function createPkce(): Pkce {
  const verifier = base64url(randomBytes(48));
  return { verifier, challenge: base64url(createHash("sha256").update(verifier).digest()) };
}

/** A fresh `state` or `nonce`. */
export function randomToken(): string {
  return base64url(randomBytes(24));
}

export type AuthorizeParams = {
  /** The issued client ID, or null for the first sign-in (dynamic registration). */
  clientId: string | null;
  hostId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  /** The saved email of the account being signed in again. */
  loginHint?: string | null;
};

export function buildAuthorizeUrl(params: AuthorizeParams): string {
  const url = new URL(AUTHORIZE_URL);
  const query = url.searchParams;
  query.set("client_id", params.clientId ?? DYNAMIC_CLIENT_ID);
  // The name hint belongs to the first registration only.
  if (!params.clientId) query.set("agent_name_hint", AGENT_NAME_HINT);
  query.set("ext_agent_host_id", params.hostId);
  query.set("response_type", "code");
  query.set("redirect_uri", params.redirectUri);
  query.set("scope", SCOPES.join(" "));
  query.set("resource", RESOURCE);
  query.set("state", params.state);
  query.set("nonce", params.nonce);
  query.set("code_challenge", params.codeChallenge);
  query.set("code_challenge_method", "S256");
  if (params.clientId && params.loginHint) query.set("login_hint", params.loginHint);
  return url.toString();
}

export type Callback = { code: string; clientId: string | null; scope: string | null };

/** The sign-in did not complete. `reason` is safe to show and to log. */
export class SignInError extends Error {
  constructor(
    readonly reason:
      | "access_denied"
      | "state_mismatch"
      | "callback_error"
      | "missing_code"
      | "missing_client_id"
      | "client_id_changed"
      | "code_rejected"
      | "token_response"
      | "id_token"
      | "wrong_account"
      | "server"
      | "timeout"
      | "cancelled",
    message: string,
  ) {
    super(message);
    this.name = "SignInError";
  }
}

/** Read the callback's query string. Validates `state` before anything else. */
export function parseCallback(query: URLSearchParams, expectedState: string): Callback {
  const state = query.get("state");
  if (!state || state !== expectedState) {
    throw new SignInError("state_mismatch", "The sign-in reply did not match this sign-in attempt. Start again.");
  }
  const error = query.get("error");
  if (error === "access_denied") {
    throw new SignInError("access_denied", "Sign-in was canceled in ChatGPT. Nothing was changed.");
  }
  if (error) {
    throw new SignInError("callback_error", `ChatGPT could not complete the sign-in (${error.slice(0, 80)}).`);
  }
  const code = query.get("code");
  if (!code) throw new SignInError("missing_code", "The sign-in reply had no authorization code. Start again.");
  return { code, clientId: query.get("client_id") || null, scope: query.get("scope") || null };
}

/**
 * Which client ID the rest of the sign-in uses. A first registration must be
 * issued one; a later sign-in may omit it but may never return another.
 */
export function resolveClientId(saved: string | null, fromCallback: string | null): string {
  if (!saved) {
    if (!fromCallback || fromCallback === DYNAMIC_CLIENT_ID) {
      throw new SignInError("missing_client_id", "ChatGPT did not issue a client ID for this install. Start again.");
    }
    return fromCallback;
  }
  if (fromCallback && fromCallback !== saved) {
    throw new SignInError("client_id_changed", "ChatGPT replied for a different app registration. Nothing was changed.");
  }
  return saved;
}

export type TokenSet = {
  accessToken: string;
  refreshToken: string;
  /** Present on sign-in; a refresh may omit it. */
  idToken: string | null;
  /** Seconds. */
  expiresIn: number;
  scopes: string[] | null;
  /** When the server says a refresh is first worthwhile, if it said. */
  earliestRefreshAt: Date | null;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function send(doFetch: FetchLike, url: string, init: RequestInit, what: string): Promise<Response> {
  try {
    return await doFetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new OAuthError(`Could not reach OpenAI to ${what}. Check the network connection.`, null, null);
  }
}

function form(fields: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(fields).toString(),
  };
}

/** The OAuth error code in a failed reply. Accepts `{error: "code"}` and `{error: {code}}`. */
async function errorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (!isObject(body)) return null;
    if (typeof body.error === "string") return body.error.slice(0, 80);
    if (isObject(body.error) && typeof body.error.code === "string") return body.error.code.slice(0, 80);
    if (typeof body.code === "string") return body.code.slice(0, 80);
  } catch {
    // Not JSON.
  }
  return null;
}

/** `earliest_refresh_at` as a date. Accepts Unix seconds or an ISO string; its format is unverified (CW-06). */
function parseInstant(value: unknown): Date | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return new Date(value > 1e11 ? value : value * 1000);
  }
  if (typeof value === "string" && value.trim()) {
    const date = /^\d+$/.test(value.trim()) ? parseInstant(Number(value)) : new Date(value);
    return date && !Number.isNaN(date.getTime()) ? date : null;
  }
  return null;
}

async function tokenRequest(doFetch: FetchLike, fields: Record<string, string>, what: string): Promise<TokenSet> {
  const response = await send(doFetch, TOKEN_URL, form(fields), what);
  if (!response.ok) {
    const code = await errorCode(response);
    throw new OAuthError(
      `OpenAI refused to ${what} (HTTP ${response.status}${code ? `, ${code}` : ""}).`,
      code,
      response.status,
    );
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!isObject(body) || typeof body.access_token !== "string" || typeof body.refresh_token !== "string") {
    throw new OAuthError(`OpenAI's reply to ${what} was missing its tokens.`, null, response.status);
  }
  if (typeof body.token_type === "string" && body.token_type.toLowerCase() !== "bearer") {
    throw new OAuthError(`OpenAI's reply to ${what} had an unexpected token type.`, null, response.status);
  }
  const expiresIn = Number(body.expires_in);
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    idToken: typeof body.id_token === "string" ? body.id_token : null,
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600,
    scopes: typeof body.scope === "string" ? body.scope.split(/\s+/).filter(Boolean) : null,
    earliestRefreshAt: parseInstant(body.earliest_refresh_at),
  };
}

export type CodeExchange = { clientId: string; code: string; codeVerifier: string; redirectUri: string };

/** Exchange the authorization code. Always with the issued client ID and the identical redirect URI. */
export function exchangeCode(doFetch: FetchLike, params: CodeExchange): Promise<TokenSet> {
  if (params.clientId === DYNAMIC_CLIENT_ID) throw new Error("The code exchange needs the issued client ID.");
  return tokenRequest(
    doFetch,
    {
      // Standard OAuth; the reference marks the literal value unverified (CW-06).
      grant_type: "authorization_code",
      client_id: params.clientId,
      code: params.code,
      code_verifier: params.codeVerifier,
      redirect_uri: params.redirectUri,
      resource: RESOURCE,
    },
    "complete the sign-in",
  );
}

/** Rotate the refresh token. `scope` is deliberately not sent. */
export function refreshTokens(doFetch: FetchLike, clientId: string, refreshToken: string): Promise<TokenSet> {
  if (clientId === DYNAMIC_CLIENT_ID) throw new Error("A refresh needs the issued client ID.");
  return tokenRequest(
    doFetch,
    { grant_type: "refresh_token", client_id: clientId, refresh_token: refreshToken, resource: RESOURCE },
    "refresh the sign-in",
  );
}

export type Discovery = { jwksUri: string; revocationEndpoint: string };

function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

/** The discovery document: where the signing keys and the revocation endpoint are. */
export async function fetchDiscovery(doFetch: FetchLike): Promise<Discovery> {
  const response = await send(doFetch, DISCOVERY_URL, { headers: { accept: "application/json" } }, "read the sign-in settings");
  if (!response.ok) {
    throw new OAuthError(`OpenAI's sign-in settings could not be read (HTTP ${response.status}).`, null, response.status);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const jwksUri = isObject(body) ? httpsUrl(body.jwks_uri) : null;
  const revocationEndpoint = isObject(body) ? httpsUrl(body.revocation_endpoint) : null;
  if (!isObject(body) || body.issuer !== ISSUER || !jwksUri || !revocationEndpoint) {
    throw new OAuthError("OpenAI's sign-in settings were not what was expected.", null, response.status);
  }
  return { jwksUri, revocationEndpoint };
}

export type RevokeOptions = {
  /** Attempts in total. Network errors and 5xx are retried with backoff. */
  attempts?: number;
  sleep?: (ms: number) => Promise<void>;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Revoke a refresh token. True when the server confirmed it (an empty 200,
 * also when the token was already invalid); false when it could not be
 * confirmed, in which case the person should disconnect the app in ChatGPT.
 */
export async function revokeRefreshToken(
  doFetch: FetchLike,
  clientId: string,
  refreshToken: string,
  options: RevokeOptions = {},
): Promise<boolean> {
  const attempts = options.attempts ?? 3;
  const sleep = options.sleep ?? wait;
  let endpoint: string | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1));
    try {
      endpoint ??= (await fetchDiscovery(doFetch)).revocationEndpoint;
      const response = await send(
        doFetch,
        endpoint,
        form({ token: refreshToken, token_type_hint: "refresh_token", client_id: clientId }),
        "sign out",
      );
      if (response.ok) return true;
      if (response.status < 500) return false;
    } catch (error) {
      if (!(error instanceof OAuthError) || !error.temporary) return false;
    }
  }
  return false;
}
