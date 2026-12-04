/**
 * Who is using the app. A device is let in only after it has been paired to
 * a household member (see ./members.ts): pairing leaves a session cookie on
 * the device, and every request is matched to its member here.
 *
 * `proxy.ts` asks this for every page and route, so nothing is served to an
 * unpaired device. Routes ask again to learn which member is calling.
 */
import { type Clock, type Db, type PairedDevice, getDb, getDeviceByTokenHash, systemClock, touchDevice } from "@/lib/db";
import { demoDevice } from "./demo";
import { SESSION_COOKIE, readCookie } from "./session";
import { hashSecret, isSessionToken } from "./tokens";

export type Account = {
  /** The household member's id, as text. This is what `research.created_by` records. */
  id: string;
  memberId: number;
  name: string;
  /**
   * The member's Sign in with ChatGPT account on this install, or null if
   * they have none. AI requests from this member use this account's plan and
   * no other.
   */
  aiAccountId: string | null;
  /** The paired device the request came from. */
  deviceId: number;
};

/** The member as the AI seam and the research report know them: whose plan, and whether they have signed in. */
export const aiMemberOf = (account: Account): { name: string; accountId: string | null } => ({
  name: account.name,
  accountId: account.aiAccountId,
});

/** "Last used" is refreshed at most this often, so reading a page does not write to the database each time. */
const LAST_SEEN_INTERVAL_MS = 60 * 60 * 1000;

export type SessionOptions = { db?: Db; clock?: Clock; env?: Record<string, string | undefined> };

/** The paired device whose session cookie these headers carry, if any. */
function deviceOfSession(headers: Headers, db: () => Db): PairedDevice | undefined {
  const token = readCookie(headers.get("cookie"), SESSION_COOKIE);
  return isSessionToken(token) ? getDeviceByTokenHash(db(), hashSecret("session", token)) : undefined;
}

/**
 * The member whose paired device sent these headers, or null. In the demo
 * (`npm run demo`) a browser on the machine itself that has no session of its
 * own is the demo's member; see ./demo.ts.
 */
export function getAccountFromHeaders(headers: Headers, options: SessionOptions = {}): Account | null {
  const db = () => options.db ?? getDb();
  const paired = deviceOfSession(headers, db) ?? demoDevice(headers, db, options.env);
  if (!paired) return null;

  const clock = options.clock ?? systemClock;
  const lastSeen = Date.parse(paired.device.lastSeenAt);
  if (Number.isNaN(lastSeen) || clock().getTime() - lastSeen > LAST_SEEN_INTERVAL_MS) {
    touchDevice(db(), paired.device.id, clock);
  }

  return {
    id: String(paired.member.id),
    memberId: paired.member.id,
    name: paired.member.name,
    aiAccountId: paired.member.accountId,
    deviceId: paired.device.id,
  };
}

/** The signed-in account for this request, or null when the device is not paired. */
export async function getSignedInAccount(request: Request, options: SessionOptions = {}): Promise<Account | null> {
  return getAccountFromHeaders(request.headers, options);
}

export function notSignedInResponse(): Response {
  return Response.json(
    { error: "This device is not paired with Cloud Wine. Ask for a pairing code on the computer that runs it." },
    { status: 401 },
  );
}
