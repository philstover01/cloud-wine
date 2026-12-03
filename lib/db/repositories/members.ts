import { and, asc, eq, gt, isNotNull, isNull, lte, or } from "drizzle-orm";
import type { Db } from "../client";
import { type Clock, systemClock, timestamp } from "../clock";
import { type Device, type Member, devices, members, pairingCodes } from "../schema";

export type MemberInput = {
  name: string;
  /** The member's Sign in with ChatGPT account on this install, if they have one. */
  accountId?: string | null;
};

export function createMember(db: Db, input: MemberInput, clock: Clock = systemClock): Member {
  return db
    .insert(members)
    .values({ name: input.name, accountId: input.accountId ?? null, createdAt: timestamp(clock) })
    .returning()
    .get();
}

/** Everyone in the household, in the order they joined. */
export function listMembers(db: Db): Member[] {
  return db.select().from(members).orderBy(asc(members.id)).all();
}

export function getMember(db: Db, id: number): Member | undefined {
  return db.select().from(members).where(eq(members.id, id)).get();
}

export function getMemberByAccountId(db: Db, accountId: string): Member | undefined {
  return db.select().from(members).where(eq(members.accountId, accountId)).get();
}

export type PairingCodeInput = {
  memberId: number;
  /** A hash of the code. The code itself is never stored. */
  codeHash: string;
  expiresAt: Date;
};

/**
 * Saves a new pairing code for a member. Their earlier codes stop working,
 * and codes that have expired or been used are cleared out.
 */
export function savePairingCode(db: Db, input: PairingCodeInput, clock: Clock = systemClock): void {
  const now = timestamp(clock);
  db.transaction((tx) => {
    tx.delete(pairingCodes)
      .where(
        or(
          eq(pairingCodes.memberId, input.memberId),
          lte(pairingCodes.expiresAt, now),
          isNotNull(pairingCodes.usedAt),
        ),
      )
      .run();
    tx.insert(pairingCodes)
      .values({
        memberId: input.memberId,
        codeHash: input.codeHash,
        createdAt: now,
        expiresAt: input.expiresAt.toISOString(),
      })
      .run();
  });
}

export type PairDeviceInput = {
  codeHash: string;
  /** A hash of the new device's session token. */
  tokenHash: string;
  label: string;
};

export type PairedDevice = { device: Device; member: Member };

/**
 * Spends a pairing code and pairs a device to the code's member, in one
 * step: a code works once, and only before it expires. Returns undefined
 * when the code is unknown, already used or expired.
 */
export function pairDevice(db: Db, input: PairDeviceInput, clock: Clock = systemClock): PairedDevice | undefined {
  const now = timestamp(clock);
  return db.transaction((tx) => {
    const spent = tx
      .update(pairingCodes)
      .set({ usedAt: now })
      .where(and(eq(pairingCodes.codeHash, input.codeHash), isNull(pairingCodes.usedAt), gt(pairingCodes.expiresAt, now)))
      .returning({ memberId: pairingCodes.memberId })
      .get();
    if (!spent) return undefined;
    const member = tx.select().from(members).where(eq(members.id, spent.memberId)).get();
    if (!member) return undefined;
    const device = tx
      .insert(devices)
      .values({ memberId: member.id, tokenHash: input.tokenHash, label: input.label, createdAt: now, lastSeenAt: now })
      .returning()
      .get();
    return { device, member };
  });
}

/** The paired device with this session token hash, and whose it is. */
export function getDeviceByTokenHash(db: Db, tokenHash: string): PairedDevice | undefined {
  const row = db
    .select({ device: devices, member: members })
    .from(devices)
    .innerJoin(members, eq(devices.memberId, members.id))
    .where(eq(devices.tokenHash, tokenHash))
    .get();
  return row ?? undefined;
}

/** Every paired device, oldest first. */
export function listDevices(db: Db): Device[] {
  return db.select().from(devices).orderBy(asc(devices.id)).all();
}

export function touchDevice(db: Db, id: number, clock: Clock = systemClock): void {
  db.update(devices).set({ lastSeenAt: timestamp(clock) }).where(eq(devices.id, id)).run();
}

/** Unpairs a device: its session stops working at once. True if there was one. */
export function deleteDevice(db: Db, id: number): boolean {
  return db.delete(devices).where(eq(devices.id, id)).returning({ id: devices.id }).all().length > 0;
}

/**
 * Removes a member. Their paired devices and pairing codes go with them (the
 * devices are unpaired at once). Research they asked for stays. True if there
 * was such a member.
 */
export function deleteMember(db: Db, id: number): boolean {
  return db.delete(members).where(eq(members.id, id)).returning({ id: members.id }).all().length > 0;
}

/** Hands every device paired to one member to another: the devices stay paired. Returns how many moved. */
export function moveDevices(db: Db, fromMemberId: number, toMemberId: number): number {
  return db
    .update(devices)
    .set({ memberId: toMemberId })
    .where(eq(devices.memberId, fromMemberId))
    .returning({ id: devices.id })
    .all().length;
}
