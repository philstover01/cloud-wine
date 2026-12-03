/**
 * ID token validation: signature against the issuer's JWKS, then issuer,
 * audience, expiry and nonce. Uses node:crypto; no JWT library.
 */
import { createPublicKey, verify, constants as cryptoConstants, type KeyObject } from "node:crypto";
import { ISSUER } from "./constants";
import { OAuthError, type FetchLike } from "./oauth";

export type IdTokenClaims = { sub: string; email: string | null };

export class IdTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdTokenError";
  }
}

type Jwk = Record<string, unknown>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Asymmetric algorithms only. "none" and the HMAC family are refused. */
const ALGORITHMS: Record<string, { hash: string; kty: string; pss?: true }> = {
  RS256: { hash: "sha256", kty: "RSA" },
  RS384: { hash: "sha384", kty: "RSA" },
  RS512: { hash: "sha512", kty: "RSA" },
  PS256: { hash: "sha256", kty: "RSA", pss: true },
  ES256: { hash: "sha256", kty: "EC" },
  ES384: { hash: "sha384", kty: "EC" },
};

function decodeJson(part: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    if (isObject(parsed)) return parsed;
  } catch {
    // Fall through.
  }
  throw new IdTokenError("The ID token could not be read.");
}

export async function fetchJwks(doFetch: FetchLike, jwksUri: string): Promise<Jwk[]> {
  let response: Response;
  try {
    response = await doFetch(jwksUri, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new OAuthError("Could not reach OpenAI to read its signing keys. Check the network connection.", null, null);
  }
  if (!response.ok) throw new OAuthError(`OpenAI's signing keys could not be read (HTTP ${response.status}).`, null, response.status);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!isObject(body) || !Array.isArray(body.keys)) throw new IdTokenError("OpenAI's signing keys were not in the expected form.");
  return body.keys.filter(isObject);
}

function signatureValid(alg: string, key: KeyObject, signed: string, signature: Buffer): boolean {
  const spec = ALGORITHMS[alg];
  const data = Buffer.from(signed, "ascii");
  if (spec.kty === "EC") return verify(spec.hash, data, { key, dsaEncoding: "ieee-p1363" }, signature);
  if (spec.pss) {
    return verify(
      spec.hash,
      data,
      { key, padding: cryptoConstants.RSA_PKCS1_PSS_PADDING, saltLength: cryptoConstants.RSA_PSS_SALTLEN_DIGEST },
      signature,
    );
  }
  return verify(spec.hash, data, key, signature);
}

export type IdTokenExpectations = {
  /** The issued client ID. */
  audience: string;
  nonce: string;
  now: Date;
  keys: Jwk[];
};

const LEEWAY_SECONDS = 60;

/** Validate an ID token and return who signed in. Throws `IdTokenError` on any failure. */
export function validateIdToken(token: string, expected: IdTokenExpectations): IdTokenClaims {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) throw new IdTokenError("The ID token could not be read.");
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJson(headerPart);
  const alg = typeof header.alg === "string" ? header.alg : "";
  const spec = Object.hasOwn(ALGORITHMS, alg) ? ALGORITHMS[alg] : null;
  if (!spec) throw new IdTokenError("The ID token is signed in a way that is not accepted.");

  const candidates = expected.keys.filter(
    (key) =>
      key.kty === spec.kty &&
      (key.use === undefined || key.use === "sig") &&
      (key.alg === undefined || key.alg === alg) &&
      (header.kid === undefined || key.kid === header.kid),
  );
  const signature = Buffer.from(signaturePart, "base64url");
  const verified = candidates.some((jwk) => {
    try {
      return signatureValid(alg, createPublicKey({ key: jwk, format: "jwk" }), `${headerPart}.${payloadPart}`, signature);
    } catch {
      return false;
    }
  });
  if (!verified) throw new IdTokenError("The ID token's signature did not verify.");

  const claims = decodeJson(payloadPart);
  if (claims.iss !== ISSUER) throw new IdTokenError("The ID token came from an unexpected issuer.");
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(expected.audience)) throw new IdTokenError("The ID token was issued for a different app.");
  const seconds = expected.now.getTime() / 1000;
  if (typeof claims.exp !== "number" || claims.exp + LEEWAY_SECONDS < seconds) {
    throw new IdTokenError("The ID token has expired.");
  }
  if (typeof claims.nonce !== "string" || claims.nonce !== expected.nonce) {
    throw new IdTokenError("The ID token does not belong to this sign-in attempt.");
  }
  if (typeof claims.sub !== "string" || !claims.sub) throw new IdTokenError("The ID token does not say who signed in.");
  return { sub: claims.sub, email: typeof claims.email === "string" && claims.email ? claims.email : null };
}
