/**
 * Credential files: one per issued client ID and identity, under
 * DATA_DIR/credentials/, owner-only (0600) and written atomically.
 * DATA_DIR is git-ignored. Tokens never leave this folder: not in logs,
 * URLs, the database or anything sent to a browser.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { getDataDir } from "@/lib/db";
import { ISSUER, PLAN_USAGE_SCOPE } from "./constants";
import { listPrivateFiles, readPrivateFile, writePrivateFile } from "./files";

export const CREDENTIALS_DIRNAME = "credentials";

export type CredentialRecord = {
  version: 1;
  /** Opaque and stable: derived from the client ID and `sub`. Safe in URLs and logs. */
  id: string;
  clientId: string;
  sub: string;
  email: string | null;
  issuer: string;
  scopes: string[];
  // The three tokens are null after sign-out or once the refresh token is unusable.
  accessToken: string | null;
  refreshToken: string | null;
  idToken: string | null;
  /** ISO time the access token expires. */
  expiresAt: string | null;
  earliestRefreshAt: string | null;
  savedAt: string;
};

/** What may be shown on the host page or logged. No tokens. */
export type AccountSummary = {
  id: string;
  email: string | null;
  /** False after sign-out or when the sign-in has lapsed. */
  signedIn: boolean;
  /** Whether the grant includes plan usage. Signed in without it means AI requests are off for this person. */
  planUsage: boolean;
  savedAt: string;
};

export type CredentialPaths = { dataDir?: string };

export function accountId(clientId: string, sub: string): string {
  return createHash("sha256").update(`${clientId}\n${sub}`).digest("hex").slice(0, 32);
}

const ID_PATTERN = /^[0-9a-f]{32}$/;

function credentialsDir(options: CredentialPaths): string {
  return path.join(options.dataDir ?? getDataDir(), CREDENTIALS_DIRNAME);
}

function fileFor(id: string, options: CredentialPaths): string {
  // Ids are checked so nothing else ever reaches the file system.
  if (!ID_PATTERN.test(id)) throw new Error("Not an account id.");
  return path.join(credentialsDir(options), `${id}.json`);
}

const stringOrNull = (value: unknown) => (typeof value === "string" && value ? value : null);

function parse(text: string | null): CredentialRecord | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || typeof r.clientId !== "string" || typeof r.sub !== "string" || !r.clientId || !r.sub) return null;
  return {
    version: 1,
    id: accountId(r.clientId, r.sub),
    clientId: r.clientId,
    sub: r.sub,
    email: stringOrNull(r.email),
    issuer: stringOrNull(r.issuer) ?? ISSUER,
    scopes: Array.isArray(r.scopes) ? r.scopes.filter((s): s is string => typeof s === "string") : [],
    accessToken: stringOrNull(r.accessToken),
    refreshToken: stringOrNull(r.refreshToken),
    idToken: stringOrNull(r.idToken),
    expiresAt: stringOrNull(r.expiresAt),
    earliestRefreshAt: stringOrNull(r.earliestRefreshAt),
    savedAt: stringOrNull(r.savedAt) ?? "",
  };
}

export async function readCredentials(id: string, options: CredentialPaths = {}): Promise<CredentialRecord | null> {
  if (!ID_PATTERN.test(id)) return null;
  const record = parse(await readPrivateFile(fileFor(id, options)));
  // A file whose contents do not match its name is not trusted.
  return record && record.id === id ? record : null;
}

export async function writeCredentials(record: CredentialRecord, options: CredentialPaths = {}): Promise<void> {
  const id = accountId(record.clientId, record.sub);
  await writePrivateFile(fileFor(id, options), `${JSON.stringify({ ...record, id }, null, 2)}\n`);
}

export async function listCredentials(options: CredentialPaths = {}): Promise<CredentialRecord[]> {
  const records: CredentialRecord[] = [];
  for (const file of await listPrivateFiles(credentialsDir(options), ".json")) {
    const id = path.basename(file, ".json");
    const record = await readCredentials(id, options);
    if (record) records.push(record);
  }
  return records.sort((a, b) => a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id));
}

export function hasPlanUsage(record: Pick<CredentialRecord, "scopes">): boolean {
  return record.scopes.includes(PLAN_USAGE_SCOPE);
}

export function summarise(record: CredentialRecord): AccountSummary {
  return {
    id: record.id,
    email: record.email,
    signedIn: record.refreshToken !== null,
    planUsage: hasPlanUsage(record),
    savedAt: record.savedAt,
  };
}

export async function listAccounts(options: CredentialPaths = {}): Promise<AccountSummary[]> {
  return (await listCredentials(options)).map(summarise);
}

/** Drop the tokens but keep who the account is and which client it belongs to. */
export function withoutTokens(record: CredentialRecord, now: Date): CredentialRecord {
  return {
    ...record,
    accessToken: null,
    refreshToken: null,
    idToken: null,
    expiresAt: null,
    earliestRefreshAt: null,
    savedAt: now.toISOString(),
  };
}
