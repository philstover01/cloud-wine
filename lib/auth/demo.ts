/**
 * The demo's way in. `npm run demo` is for looking around, so the browser on
 * the machine that runs it is not asked to pair: the demo seed adds a member
 * with one device that stands for that browser, and in demo mode a request
 * made on the machine itself, carrying no session of its own, counts as
 * coming from that device.
 *
 * Three things have to be true, and outside the demo the first never is:
 * demo mode is on (`CLOUD_WINE_DEMO=1`), the request is from the machine
 * itself (`isLoopbackRequest`), and the database holds the demo's device,
 * which only the demo seed writes and only into an empty database. A phone or
 * any other machine still has to pair, demo or not.
 */
import { type Clock, type Db, type PairedDevice, createMember, getDeviceByTokenHash, pairDevice, savePairingCode, systemClock } from "@/lib/db";
import { isDemoMode } from "@/lib/demo/mode";
import { isLoopbackRequest } from "./host";
import { PAIRING_CODE_TTL_MS, hashSecret, newPairingCode } from "./tokens";

export const DEMO_MEMBER_NAME = "Demo";
export const DEMO_DEVICE_LABEL = "This computer";

/**
 * What marks the demo's device in the database. It is the hash of something
 * that is not a session token (those are 43 characters), so no cookie can
 * ever match it: the device is reached through `demoDevice` or not at all.
 */
export const DEMO_DEVICE_HASH = hashSecret("session", "the demo's own browser");

/** Adds the demo's member and their one device. Called by the demo seed, as it fills an empty database. */
export function createDemoMember(db: Db, clock: Clock = systemClock): PairedDevice {
  const member = createMember(db, { name: DEMO_MEMBER_NAME, accountId: null }, clock);
  // Paired the way any device is, with a code made and spent on the spot.
  const codeHash = hashSecret("pairing-code", newPairingCode());
  savePairingCode(db, { memberId: member.id, codeHash, expiresAt: new Date(clock().getTime() + PAIRING_CODE_TTL_MS) }, clock);
  const paired = pairDevice(db, { codeHash, tokenHash: DEMO_DEVICE_HASH, label: DEMO_DEVICE_LABEL }, clock);
  if (!paired) throw new Error("The demo's own device could not be paired.");
  return paired;
}

type Env = Record<string, string | undefined>;

/** The demo's device, when these headers may use it; otherwise undefined. `db` is opened only if it is needed. */
export function demoDevice(headers: Headers, db: () => Db, env: Env = process.env): PairedDevice | undefined {
  if (!isDemoMode(env) || !isLoopbackRequest(headers)) return undefined;
  return getDeviceByTokenHash(db(), DEMO_DEVICE_HASH);
}
