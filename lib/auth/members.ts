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
  deleteMember,
  getMember,
  getMemberByAccountId,
  listDevices,
  listMembers,
  moveDevices,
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

export type RemovedMember =
  | { ok: true; member: Member; /** How many devices were unpaired with them. */ unpaired: number }
  | { ok: false; reason: "unknown-member" }
  /** They still have paired devices, and nobody said to unpair them. */
  | { ok: false; reason: "has-devices"; member: Member; devices: number }
  /** Their Sign in with ChatGPT is still saved here, so they would be added again at once. */
  | { ok: false; reason: "signed-in"; member: Member };

export type RemoveOptions = {
  /** True once the person removing has said the member's devices may be unpaired. */
  confirmed?: boolean;
  /** The Sign in with ChatGPT accounts saved on this install. */
  accounts?: Pick<AccountSummary, "id">[];
};

/**
 * Removes a person from the household. Refused while they have paired
 * devices, unless `confirmed`: then the devices are unpaired with them.
 * Refused for a person whose Sign in with ChatGPT is saved on this install:
 * a saved sign-in is what makes someone a member (`syncMembersFromSignIns`),
 * so they would be back at the next look.
 */
export function removeMember(db: Db, memberId: number, options: RemoveOptions = {}): RemovedMember {
  const member = getMember(db, memberId);
  if (!member) return { ok: false, reason: "unknown-member" };
  if (member.accountId && (options.accounts ?? []).some((account) => account.id === member.accountId)) {
    return { ok: false, reason: "signed-in", member };
  }
  const devices = listDevices(db).filter((device) => device.memberId === member.id).length;
  if (devices > 0 && !options.confirmed) return { ok: false, reason: "has-devices", member, devices };
  return deleteMember(db, member.id) ? { ok: true, member, unpaired: devices } : { ok: false, reason: "unknown-member" };
}

export type MovedDevices =
  | { ok: true; from: Member; to: Member; moved: number }
  | { ok: false; reason: "unknown-member" | "same-member" | "not-signed-in" };

/**
 * Moves every device paired to one member to a member who has signed in with
 * ChatGPT, so those phones use that person's plan from their next request.
 * The devices stay paired; the first member stays in the household, with no
 * devices, until removed.
 */
export function moveMemberDevices(db: Db, fromMemberId: number, toMemberId: number): MovedDevices {
  const from = getMember(db, fromMemberId);
  const to = getMember(db, toMemberId);
  if (!from || !to) return { ok: false, reason: "unknown-member" };
  if (from.id === to.id) return { ok: false, reason: "same-member" };
  if (!to.accountId) return { ok: false, reason: "not-signed-in" };
  return { ok: true, from, to, moved: moveDevices(db, from.id, to.id) };
}

const tidyName = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * True when a name typed by hand ("Phil") looks like the person behind a
 * signed-in member's name, which is their email ("phil@example.com",
 * "phil.stover@example.com").
 */
export function looksLikeSamePerson(handName: string, signedInName: string): boolean {
  const hand = tidyName(handName);
  const signedIn = tidyName(signedInName);
  if (!hand || !signedIn) return false;
  if (hand === signedIn) return true;
  const at = signedIn.indexOf("@");
  if (at <= 0) return false;
  const local = signedIn.slice(0, at);
  const pieces = local.split(/[._+-]+/).filter(Boolean);
  return hand === local || hand === pieces[0] || hand === pieces.join(" ");
}

export type MoveOffer = {
  /** The member added by hand, with at least one paired device. */
  from: HouseholdMember;
  /** The member who signed in with ChatGPT. */
  to: HouseholdMember;
  why: "same-name" | "used-here";
};

/**
 * Whose devices it makes sense to offer to a signed-in member: a member added
 * by hand who has paired devices and either has the same name, or is the one
 * this browser on the host is paired as (`usedHere`). The second is offered
 * only to a signed-in member with no devices yet, that is, one who has just
 * signed in. Nothing is moved here; see `moveMemberDevices`.
 */
export function moveOffers(db: Db, options: { usedHere?: number | null } = {}): MoveOffer[] {
  const household = listHousehold(db);
  const byHand = household.filter((member) => !member.accountId && member.devices.length > 0);
  const offers: MoveOffer[] = [];
  for (const to of household.filter((member) => member.accountId)) {
    for (const from of byHand) {
      if (looksLikeSamePerson(from.name, to.name)) offers.push({ from, to, why: "same-name" });
      else if (from.id === options.usedHere && to.devices.length === 0) offers.push({ from, to, why: "used-here" });
    }
  }
  return offers;
}
