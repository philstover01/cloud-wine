/**
 * A signed-in account's access token, refreshed when it is about to expire,
 * and sign-out.
 *
 * Refresh tokens rotate: each one works once. So refreshes are serialized
 * per account, and the credential file is read again inside the queue: a
 * request that waited behind a refresh uses the token that refresh saved
 * instead of spending the old one a second time.
 */
import { aiFetch } from "../http";
import { AiConfigurationError, AiNotPermittedError, AiSignInRequiredError, AiUnavailableError } from "../types";
import {
  hasPlanUsage,
  readCredentials,
  summarise,
  withoutTokens,
  writeCredentials,
  type AccountSummary,
  type CredentialPaths,
  type CredentialRecord,
} from "./credentials";
import { OAuthError, refreshTokens, revokeRefreshToken, type FetchLike, type RevokeOptions } from "./oauth";

/** Refresh when the access token has less than this left. */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export const SIGN_IN_AGAIN_MESSAGE =
  "The ChatGPT sign-in has lapsed. Sign in again on the computer that runs Cloud Wine (npm run signin).";
export const NOT_SIGNED_IN_MESSAGE =
  "Nobody is signed in with ChatGPT yet. Sign in on the computer that runs Cloud Wine (npm run signin).";
export const PLAN_USAGE_OFF_MESSAGE =
  "This ChatGPT sign-in does not include plan usage, so AI requests are off for it. Sign in again and allow it, or use an API key (AI_PROVIDER=openai).";

export type SessionOptions = CredentialPaths & { fetch?: FetchLike; now?: () => Date };

// One queue per credential file, shared by every copy of this module in the process.
const QUEUES_KEY = Symbol.for("cloud-wine.chatgpt.refresh-queues");
type Queues = Map<string, Promise<unknown>>;
function queues(): Queues {
  const holder = globalThis as unknown as Record<symbol, Queues | undefined>;
  return (holder[QUEUES_KEY] ??= new Map());
}

/** Run `task` after every earlier task for the same account has settled. */
function serialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const all = queues();
  const previous = all.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  const tail = next.catch(() => undefined);
  all.set(key, tail);
  void tail.then(() => {
    if (all.get(key) === tail) all.delete(key);
  });
  return next;
}

const queueKey = (id: string, options: CredentialPaths) => `${options.dataDir ?? ""}\n${id}`;

function isFresh(record: CredentialRecord, now: Date): boolean {
  if (!record.accessToken || !record.expiresAt) return false;
  const expires = Date.parse(record.expiresAt);
  if (Number.isNaN(expires)) return false;
  const remaining = expires - now.getTime();
  if (remaining <= 0) return false;
  if (remaining > REFRESH_MARGIN_MS) return true;
  // Inside the margin, but the server asked us not to refresh yet: the token still works.
  const earliest = record.earliestRefreshAt ? Date.parse(record.earliestRefreshAt) : Number.NaN;
  return !Number.isNaN(earliest) && now.getTime() < earliest;
}

export type AccessTokenOptions = SessionOptions & {
  /**
   * An access token the API just refused. If it is still the saved one, a
   * refresh is forced; if a newer one has been saved since, that is returned.
   */
  rejectedToken?: string;
};

/**
 * A usable access token for one account. Throws `AiSignInRequiredError` when
 * the person must sign in again, `AiNotPermittedError` when the grant has no
 * plan usage, and `AiUnavailableError` when the refresh could not be tried
 * (credentials are kept in that case).
 */
export async function getAccessToken(id: string, options: AccessTokenOptions = {}): Promise<string> {
  const now = options.now ?? (() => new Date());
  const usable = (record: CredentialRecord) =>
    isFresh(record, now()) && record.accessToken !== options.rejectedToken ? record.accessToken : null;

  const first = await readCredentials(id, options);
  if (!first) throw new AiSignInRequiredError(NOT_SIGNED_IN_MESSAGE);
  if (!first.refreshToken) throw new AiSignInRequiredError(SIGN_IN_AGAIN_MESSAGE);
  if (!hasPlanUsage(first)) throw new AiNotPermittedError(PLAN_USAGE_OFF_MESSAGE);
  const ready = usable(first);
  if (ready) return ready;

  return serialized(queueKey(id, options), async () => {
    // Read again: the refresh we waited behind may already have done the work.
    const record = await readCredentials(id, options);
    if (!record?.refreshToken) throw new AiSignInRequiredError(SIGN_IN_AGAIN_MESSAGE);
    const already = usable(record);
    if (already) return already;

    let tokens;
    try {
      tokens = await refreshTokens(options.fetch ?? aiFetch, record.clientId, record.refreshToken);
    } catch (error) {
      if (error instanceof OAuthError && error.terminal) {
        // The refresh token is spent or revoked. Clear it; keep who the account is.
        await writeCredentials(withoutTokens(record, now()), options);
        throw new AiSignInRequiredError(SIGN_IN_AGAIN_MESSAGE, { code: error.code });
      }
      if (error instanceof OAuthError && error.code === "invalid_client") {
        throw new AiConfigurationError(
          "OpenAI did not recognize this install's app registration (invalid_client). The saved client ID is wrong.",
        );
      }
      if (error instanceof OAuthError) {
        // Network trouble or a server error says nothing about the credentials: keep them.
        throw new AiUnavailableError("The ChatGPT sign-in could not be refreshed just now. Try again in a little while.", {
          code: error.code,
        });
      }
      throw error;
    }

    // Access token, expiry, scopes and refresh token are replaced together, in one write.
    const at = now();
    const updated: CredentialRecord = {
      ...record,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      idToken: tokens.idToken ?? record.idToken,
      scopes: tokens.scopes ?? record.scopes,
      expiresAt: new Date(at.getTime() + tokens.expiresIn * 1000).toISOString(),
      earliestRefreshAt: tokens.earliestRefreshAt?.toISOString() ?? null,
      savedAt: at.toISOString(),
    };
    await writeCredentials(updated, options);
    if (!hasPlanUsage(updated)) throw new AiNotPermittedError(PLAN_USAGE_OFF_MESSAGE);
    return tokens.accessToken;
  });
}

export type SignOutResult = {
  account: AccountSummary;
  /** False when OpenAI did not confirm: the person should also disconnect Cloud Wine in ChatGPT settings. */
  revoked: boolean;
};

/**
 * Sign one account out: revoke its refresh token, then clear its tokens.
 * The tokens are cleared locally even when revocation cannot be confirmed.
 * The account-to-client mapping and the host ID are kept.
 */
export async function signOut(id: string, options: SessionOptions & RevokeOptions = {}): Promise<SignOutResult | null> {
  const now = options.now ?? (() => new Date());
  // Queued behind any refresh in flight, so requests for this account stop first
  // and the token revoked is the current one.
  return serialized(queueKey(id, options), async () => {
    const record = await readCredentials(id, options);
    if (!record) return null;
    let revoked = true;
    if (record.refreshToken) {
      revoked = await revokeRefreshToken(options.fetch ?? aiFetch, record.clientId, record.refreshToken, {
        attempts: options.attempts,
        sleep: options.sleep,
      });
    }
    const cleared = withoutTokens(record, now());
    await writeCredentials(cleared, options);
    return { account: summarise(cleared), revoked };
  });
}
