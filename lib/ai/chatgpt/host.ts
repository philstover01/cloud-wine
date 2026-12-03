/**
 * What identifies this install to Sign in with ChatGPT: the host ID, created
 * once and kept for good, and the client ID issued at the first sign-in.
 * Both are identifiers, not credentials.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import { getDataDir } from "@/lib/db";
import { DYNAMIC_CLIENT_ID } from "./constants";
import { createPrivateFile, readPrivateFile, writePrivateFile } from "./files";

export const SIWC_DIRNAME = "siwc";
const HOST_ID_FILE = "host-id";
const CLIENT_FILE = "client.json";
const HOST_ID_PATTERN = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type SiwcPaths = { dataDir?: string };

const siwcDir = (options: SiwcPaths) => path.join(options.dataDir ?? getDataDir(), SIWC_DIRNAME);

/**
 * The host ID (`urn:uuid:<v4>`), created on first use and reused forever.
 * Restarting or signing in again never makes a new one.
 */
export async function getOrCreateHostId(options: SiwcPaths = {}): Promise<string> {
  const file = path.join(siwcDir(options), HOST_ID_FILE);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const saved = (await readPrivateFile(file))?.trim();
    if (saved) {
      if (!HOST_ID_PATTERN.test(saved)) {
        throw new Error(`The host ID in ${file} is not a urn:uuid value. Restore it from a backup; do not replace it.`);
      }
      return saved;
    }
    const created = `urn:uuid:${randomUUID()}`;
    if (await createPrivateFile(file, `${created}\n`)) return created;
    // Another process created it first: read theirs.
  }
  throw new Error(`Could not create the host ID at ${file}.`);
}

export type ClientRegistration = { clientId: string; registeredAt: string };

/** The client ID issued by dynamic registration, or null before the first sign-in. */
export async function readClientRegistration(options: SiwcPaths = {}): Promise<ClientRegistration | null> {
  const text = await readPrivateFile(path.join(siwcDir(options), CLIENT_FILE));
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null) {
      const { clientId, registeredAt } = parsed as Record<string, unknown>;
      if (typeof clientId === "string" && clientId && clientId !== DYNAMIC_CLIENT_ID) {
        return { clientId, registeredAt: typeof registeredAt === "string" ? registeredAt : "" };
      }
    }
  } catch {
    // Fall through: an unreadable file is treated as "not registered".
  }
  return null;
}

/** Keep the issued client ID. An existing registration is never replaced by a different one. */
export async function saveClientRegistration(
  clientId: string,
  options: SiwcPaths & { now?: () => Date } = {},
): Promise<ClientRegistration> {
  if (!clientId || clientId === DYNAMIC_CLIENT_ID) throw new Error("That is not an issued client ID.");
  const existing = await readClientRegistration(options);
  if (existing) {
    if (existing.clientId !== clientId) throw new Error("This install is already registered with a different client ID.");
    return existing;
  }
  const registration = { clientId, registeredAt: (options.now ?? (() => new Date()))().toISOString() };
  await writePrivateFile(path.join(siwcDir(options), CLIENT_FILE), `${JSON.stringify(registration, null, 2)}\n`);
  return registration;
}
