/**
 * Signing in, as a host action: a browser on the machine that runs Cloud Wine
 * is sent to ChatGPT and comes back to a listener on 127.0.0.1. Phones never
 * do this (docs/reference/siwc/README.md, "Design for Cloud Wine").
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { aiFetch } from "../http";
import { DEFAULT_REDIRECT_PORT, REDIRECT_HOST, REDIRECT_PATH, redirectUri } from "./constants";
import {
  accountId,
  readCredentials,
  summarise,
  writeCredentials,
  type AccountSummary,
  type CredentialPaths,
  type CredentialRecord,
} from "./credentials";
import { getOrCreateHostId, readClientRegistration, saveClientRegistration } from "./host";
import { IdTokenError, fetchJwks, validateIdToken } from "./idToken";
import {
  OAuthError,
  SignInError,
  buildAuthorizeUrl,
  createPkce,
  exchangeCode,
  fetchDiscovery,
  parseCallback,
  randomToken,
  resolveClientId,
  type FetchLike,
} from "./oauth";
import { ISSUER } from "./constants";

export type SignInOptions = CredentialPaths & {
  fetch?: FetchLike;
  now?: () => Date;
  /** Sign this saved account in again. The reply must be for the same person. */
  accountId?: string;
};

export type SignInResult = {
  account: AccountSummary;
  /** True when this sign-in registered the install (the first one ever). */
  registered: boolean;
};

export type PendingSignIn = {
  /** Open this in a browser on this machine. */
  authorizeUrl: string;
  redirectUri: string;
  /** Finish with the callback's query string. Works once. */
  complete(query: URLSearchParams): Promise<SignInResult>;
};

/**
 * Prepare a sign-in: make sure the host ID exists, then build the authorize
 * URL with fresh state, nonce and PKCE. The caller must already be listening
 * on `redirect` before the browser is opened.
 */
export async function beginSignIn(redirect: string, options: SignInOptions = {}): Promise<PendingSignIn> {
  const doFetch = options.fetch ?? aiFetch;
  const now = options.now ?? (() => new Date());

  // The host ID is persisted before the first authorize request, and never changes.
  const hostId = await getOrCreateHostId(options);
  const registration = await readClientRegistration(options);

  let again: CredentialRecord | null = null;
  if (options.accountId) {
    again = await readCredentials(options.accountId, options);
    if (!again) throw new SignInError("wrong_account", "That account is not saved on this computer.");
  }

  const state = randomToken();
  const nonce = randomToken();
  const pkce = createPkce();
  const authorizeUrl = buildAuthorizeUrl({
    clientId: registration?.clientId ?? null,
    hostId,
    redirectUri: redirect,
    state,
    nonce,
    codeChallenge: pkce.challenge,
    loginHint: again?.email,
  });

  let used = false;

  async function complete(query: URLSearchParams): Promise<SignInResult> {
    // A reply with the wrong state is not ours; it does not use up the attempt.
    const callback = parseCallback(query, state);
    if (used) throw new SignInError("code_rejected", "This sign-in has already been completed. Start again.");
    used = true;

    const clientId = resolveClientId(registration?.clientId ?? null, callback.clientId);
    // Keep the issued client ID before the exchange, so a failed exchange restarts with it.
    if (!registration) await saveClientRegistration(clientId, { ...options, now });

    let tokens;
    try {
      tokens = await exchangeCode(doFetch, {
        clientId,
        code: callback.code,
        codeVerifier: pkce.verifier,
        redirectUri: redirect,
      });
    } catch (error) {
      if (error instanceof OAuthError && error.code === "invalid_grant") {
        throw new SignInError("code_rejected", "ChatGPT did not accept the sign-in code. Start the sign-in again.");
      }
      if (error instanceof OAuthError) throw new SignInError("server", error.message);
      throw error;
    }
    if (!tokens.idToken) throw new SignInError("token_response", "ChatGPT's reply did not say who signed in. Start again.");

    let claims;
    try {
      const discovery = await fetchDiscovery(doFetch);
      const keys = await fetchJwks(doFetch, discovery.jwksUri);
      claims = validateIdToken(tokens.idToken, { audience: clientId, nonce, now: now(), keys });
    } catch (error) {
      if (error instanceof IdTokenError) throw new SignInError("id_token", `${error.message} Nothing was saved.`);
      if (error instanceof OAuthError) throw new SignInError("server", error.message);
      throw error;
    }

    // Signing in again must be the same person, or their credentials stay as they are.
    if (again && (again.sub !== claims.sub || again.clientId !== clientId)) {
      throw new SignInError(
        "wrong_account",
        "A different ChatGPT account signed in than the one selected. Nothing was changed.",
      );
    }

    const at = now();
    const record: CredentialRecord = {
      version: 1,
      id: accountId(clientId, claims.sub),
      clientId,
      sub: claims.sub,
      email: claims.email,
      issuer: ISSUER,
      // Granted scopes come from the token reply; the callback's are the fallback.
      scopes: tokens.scopes ?? callback.scope?.split(/\s+/).filter(Boolean) ?? [],
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      idToken: tokens.idToken,
      expiresAt: new Date(at.getTime() + tokens.expiresIn * 1000).toISOString(),
      earliestRefreshAt: tokens.earliestRefreshAt?.toISOString() ?? null,
      savedAt: at.toISOString(),
    };
    // Without the plan-usage scope the sign-in is still kept; it is just marked as having no plan usage.
    await writeCredentials(record, options);
    return { account: summarise(record), registered: !registration };
  }

  return { authorizeUrl, redirectUri: redirect, complete };
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** The page the browser lands on after ChatGPT. Colours from DESIGN.md; no assets, so it works with no app running. */
export function resultPage(title: string, message: string, returnTo?: string | null): string {
  const back = returnTo
    ? `<p><a href="${escapeHtml(returnTo)}">Back to Cloud Wine</a></p>`
    : "<p>You can close this tab.</p>";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)} · Cloud Wine</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #F3F6FA; color: #1E2430;
    font-family: "DM Sans", ui-sans-serif, system-ui, sans-serif; }
  main { max-width: 26rem; margin: 1.5rem; padding: 1.5rem; background: #FFFFFF; border: 1px solid #C9D8EA; border-radius: 14px; }
  h1 { margin: 0 0 0.5rem; font-size: 1.25rem; color: #6B1F3A; }
  p { margin: 0.5rem 0 0; line-height: 1.5; }
  a { color: #4A6FA5; }
</style>
</head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${back}</main></body>
</html>`;
}

export function successMessage(result: SignInResult): string {
  const who = result.account.email ?? "your ChatGPT account";
  return result.account.planUsage
    ? `Cloud Wine can now use the ChatGPT plan of ${who}.`
    : `Signed in as ${who}, but plan usage was not allowed, so AI requests are off for this account. Sign in again and allow it, or use an API key.`;
}

export type LoopbackOptions = SignInOptions & {
  /** Preferred port. If it is taken, any free port is used: only the port may vary. */
  port?: number;
  /** How long to wait for the browser to come back. */
  timeoutMs?: number;
  /** A loopback address of the app to link back to from the result page. */
  returnTo?: string | null;
};

export type LoopbackSignIn = {
  authorizeUrl: string;
  redirectUri: string;
  /** Settles when the browser comes back, the wait times out, or `cancel` is called. */
  result: Promise<SignInResult>;
  cancel(): void;
};

export const DEFAULT_SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000;

function listen(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    // 127.0.0.1 only: the listener is never reachable from another machine.
    server.listen(port, REDIRECT_HOST, () => {
      server.off("error", onError);
      resolve();
    });
  });
}

/**
 * Start the loopback listener, then prepare the sign-in. The listener is up
 * before the authorize URL exists, so it is always up before a browser opens it.
 */
export async function startLoopbackSignIn(options: LoopbackOptions = {}): Promise<LoopbackSignIn> {
  let pending: PendingSignIn | null = null;
  let settle: { resolve: (result: SignInResult) => void; reject: (error: Error) => void };
  const result = new Promise<SignInResult>((resolve, reject) => {
    settle = { resolve, reject };
  });
  // The caller may not be waiting (the host page is not); a failure is still reported on the result page.
  result.catch(() => undefined);

  let finished = false;
  const server = http.createServer((request, response) => {
    const send = (status: number, html: string) => {
      response.writeHead(status, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      });
      response.end(html);
    };
    const port = (server.address() as AddressInfo).port;
    const url = new URL(request.url ?? "/", redirectUri(port));
    if (request.method !== "GET" || url.pathname !== REDIRECT_PATH || request.headers.host !== `${REDIRECT_HOST}:${port}`) {
      send(404, resultPage("Not found", "This address only completes a Cloud Wine sign-in."));
      return;
    }
    if (!pending || finished) {
      send(400, resultPage("Sign-in not completed", "This sign-in is no longer waiting. Start it again.", options.returnTo));
      return;
    }
    pending.complete(url.searchParams).then(
      (signedIn) => {
        send(200, resultPage("Signed in", successMessage(signedIn), options.returnTo));
        finish(() => settle.resolve(signedIn));
      },
      (error: unknown) => {
        const known = error instanceof SignInError;
        send(400, resultPage("Sign-in not completed", known ? error.message : "Something went wrong. Start the sign-in again.", options.returnTo));
        // A reply with the wrong state is not ours: keep waiting for the real one.
        if (known && error.reason === "state_mismatch") return;
        finish(() => settle.reject(error instanceof Error ? error : new Error("Sign-in failed.")));
      },
    );
  });

  const timer = setTimeout(() => {
    finish(() => settle.reject(new SignInError("timeout", "Nobody completed the sign-in in time. Start it again.")));
  }, options.timeoutMs ?? DEFAULT_SIGN_IN_TIMEOUT_MS);
  timer.unref();

  function finish(report: () => void) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    report();
    // Let the result page finish sending, then stop listening.
    setImmediate(() => {
      server.close();
      server.closeIdleConnections();
    });
  }

  const preferred = options.port ?? DEFAULT_REDIRECT_PORT;
  try {
    await listen(server, preferred);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || preferred === 0) throw error;
    await listen(server, 0);
  }

  try {
    pending = await beginSignIn(redirectUri((server.address() as AddressInfo).port), options);
  } catch (error) {
    finish(() => settle.reject(error instanceof Error ? error : new Error("Sign-in failed.")));
    throw error;
  }

  return {
    authorizeUrl: pending.authorizeUrl,
    redirectUri: pending.redirectUri,
    result,
    cancel: () => finish(() => settle.reject(new SignInError("cancelled", "The sign-in was canceled."))),
  };
}

// One sign-in at a time for the host page, shared by every copy of this module in the process.
const CURRENT_KEY = Symbol.for("cloud-wine.chatgpt.host-sign-in");

/** Start a sign-in for the host page, cancelling any earlier one that is still waiting. */
export async function startHostSignIn(options: LoopbackOptions = {}): Promise<LoopbackSignIn> {
  const holder = globalThis as unknown as Record<symbol, LoopbackSignIn | undefined>;
  holder[CURRENT_KEY]?.cancel();
  holder[CURRENT_KEY] = undefined;
  // Give a cancelled listener a moment to release the preferred port.
  await new Promise((resolve) => setImmediate(resolve));
  const started = await startLoopbackSignIn(options);
  holder[CURRENT_KEY] = started;
  return started;
}
