/**
 * Household members and the devices paired to them.
 *
 * A member is created by a completed Sign in with ChatGPT on the host, or,
 * when the AI provider needs no sign-in (the stub or an API key), by the
 * local command `npm run member -- add "Name"`. Phones cannot sign in to
 * ChatGPT (the sign-in returns to 127.0.0.1), so they pair instead: the host
 * makes a one-time code for a member, and entering it on a phone leaves a
 * session cookie tied to that member.
 */
import { listAccounts, type AccountSummary } from "@/lib/ai/chatgpt";
import {
  type Clock,
  type Db,
  type Device,
  type Member,
  createMember,
  deleteDevice,
  getMember,
  getMemberByAccountId,
  listDevices,
  listMembers,
  pairDevice,
  savePairingCode,
  systemClock,
} from "@/lib/db";
import { PAIRING_CODE_TTL_MS, hashSecret, newPairingCode, newSessionToken, normalizePairingCode } from "./tokens";

export const MAX_NAME_LENGTH = 60;

export class MemberError extends Error {
  constructor(
    readonly reason: "name" | "needs-sign-in" | "unknown-member",
    message: string,
  ) {
    super(message);
    this.name = "MemberError";
  }
}

type Env = Record<string, string | undefined>;

const aiProviderName = (env: Env) => (env.AI_PROVIDER ?? "").trim().toLowerCase() || "stub";

/**
 * Makes sure every Sign in with ChatGPT account saved on this install has a
 * household member. Signing in is what creates a member; this is how the
 * database hears about it, whichever process the sign-in ran in. Members are
 * never removed here: signing out of ChatGPT turns a person's AI requests
 * off, it does not unpair their phone.
 */
export async function syncMembersFromSignIns(
  db: Db,
  options: { accounts?: AccountSummary[]; dataDir?: string; clock?: Clock } = {},
): Promise<Member[]> {
  const accounts = options.accounts ?? (await listAccounts({ dataDir: options.dataDir }));
  const created: Member[] = [];
  for (const account of accounts) {
    if (getMemberByAccountId(db, account.id)) continue;
    created.push(createMember(db, { name: account.email ?? "ChatGPT account", accountId: account.id }, options.clock));
  }
  return created;
}

/**
 * Adds a member without a ChatGPT sign-in. Only when the AI provider needs
 * none: with Sign in with ChatGPT, a member is a person who has signed in.
 */
export function addLocalMember(db: Db, name: string, options: { env?: Env; clock?: Clock } = {}): Member {
  if (aiProviderName(options.env ?? process.env) === "chatgpt") {
    throw new MemberError(
      "needs-sign-in",
      "With AI_PROVIDER=chatgpt, a person joins the household by signing in with ChatGPT on this computer: npm run signin",
    );
  }
  const tidy = name.replace(/\s+/g, " ").trim();
  if (!tidy || tidy.length > MAX_NAME_LENGTH) {
    throw new MemberError("name", `Give the person a name of up to ${MAX_NAME_LENGTH} characters.`);
  }
  return createMember(db, { name: tidy }, options.clock);
}

export type NewPairingCode = { member: Member; code: string; expiresAt: Date };

/**
 * A new one-time pairing code for a member. It works once, for ten minutes,
 * and replaces any earlier code for the same person. Only its hash is saved.
 */
export function createPairingCode(db: Db, memberId: number, clock: Clock = systemClock): NewPairingCode {
  const member = getMember(db, memberId);
  if (!member) throw new MemberError("unknown-member", "That person is not in the household.");
  const code = newPairingCode();
  const expiresAt = new Date(clock().getTime() + PAIRING_CODE_TTL_MS);
  savePairingCode(db, { memberId, codeHash: hashSecret("pairing-code", code), expiresAt }, clock);
  return { member, code, expiresAt };
}

export type Pairing = { member: Member; device: Device; /** Goes in the device's cookie. Not stored. */ token: string };

/** Pairs a device with the code someone typed. Null when the code is wrong, used or expired. */
export function pairWithCode(db: Db, typed: unknown, label: string, clock: Clock = systemClock): Pairing | null {
  const code = normalizePairingCode(typed);
  if (!code) return null;
  const token = newSessionToken();
  const paired = pairDevice(
    db,
    { codeHash: hashSecret("pairing-code", code), tokenHash: hashSecret("session", token), label },
    clock,
  );
  return paired ? { ...paired, token } : null;
}

/** Unpairs a device: its cookie stops working at once. */
export function unpairDevice(db: Db, deviceId: number): boolean {
  return deleteDevice(db, deviceId);
}

export type HouseholdMember = Member & { devices: Device[] };

/** Everyone in the household with their paired devices, for the host's page. */
export function listHousehold(db: Db): HouseholdMember[] {
  const devices = listDevices(db);
  return listMembers(db).map((member) => ({ ...member, devices: devices.filter((d) => d.memberId === member.id) }));
}

/** Finds one member by name or email, ignoring case. Null when there is none or more than one. */
export function findMemberByName(db: Db, name: string): Member | null {
  const wanted = name.trim().toLowerCase();
  const matches = listMembers(db).filter((member) => member.name.toLowerCase() === wanted);
  return matches.length === 1 ? matches[0] : null;
}
