/**
 * The two secrets of pairing: the short code typed on a phone, and the long
 * session token kept in that phone's cookie. Both are random, and only a
 * hash of either is ever stored, so reading the database gives nobody a way in.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";

/** No I, L, O or U and no 0 or 1: nothing that is misread from one screen to another. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export const PAIRING_CODE_LENGTH = 8;
/** A pairing code works for this long. */
export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;

/** A new pairing code, as stored and compared: eight characters, no separator. */
export function newPairingCode(): string {
  let code = "";
  for (let i = 0; i < PAIRING_CODE_LENGTH; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** How a code is shown: two groups of four. */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * What someone typed, tidied for comparison: case, spaces and the dash do not
 * matter. Null when it cannot be a code at all.
 */
export function normalizePairingCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 64) return null;
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== PAIRING_CODE_LENGTH) return null;
  for (const character of code) if (!CODE_ALPHABET.includes(character)) return null;
  return code;
}

/** A new session token: 256 random bits. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function isSessionToken(value: unknown): value is string {
  return typeof value === "string" && SESSION_TOKEN.test(value);
}

/** The stored form of a code or token. The label keeps the two kinds apart. */
export function hashSecret(kind: "pairing-code" | "session", secret: string): string {
  return createHash("sha256").update(`cloud-wine:${kind}:${secret}`).digest("hex");
}
