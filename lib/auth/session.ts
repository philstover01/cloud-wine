/**
 * The session cookie a paired device carries. It holds a random token and
 * nothing else; whose device it is lives in the database.
 */
export const SESSION_COOKIE = "cw_session";
/** 400 days, the longest a browser will keep a cookie. */
export const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

/** The value of one cookie in a Cookie header, or null. */
export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/** True when the browser reached the app over HTTPS (Tailscale Serve says so in X-Forwarded-Proto). */
function isHttps(headers: Headers): boolean {
  const proto = headers.get("x-forwarded-proto");
  return proto !== null && proto.split(",")[0].trim().toLowerCase() === "https";
}

/**
 * The Set-Cookie value for a newly paired device. Http-only, so page scripts
 * cannot read it; `Secure` whenever the device came over HTTPS (it is left
 * off only for a browser on the host itself, which uses plain http://127.0.0.1).
 */
export function sessionCookie(token: string, requestHeaders: Headers): string {
  const attributes = [`${SESSION_COOKIE}=${token}`, "Path=/", `Max-Age=${SESSION_MAX_AGE_SECONDS}`, "HttpOnly", "SameSite=Lax"];
  if (isHttps(requestHeaders)) attributes.push("Secure");
  return attributes.join("; ");
}

/** What kind of device a User-Agent looks like, for the host's list of paired devices. */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows computer";
  if (/Linux|CrOS/.test(ua)) return "Computer";
  return "Device";
}
