/**
 * Host-only access: pages and routes that are served only to a browser on
 * the machine that runs Cloud Wine (sign-in with ChatGPT, and later the
 * household members page).
 *
 * The app listens on 127.0.0.1 and phones reach it through a proxy on the
 * same machine (Tailscale Serve), so "the connection came from 127.0.0.1" is
 * true for phones too. A request counts as local only when nothing about it
 * says it was forwarded: the address it was sent to is a loopback address,
 * and every hop recorded in X-Forwarded-For (which Next.js fills in with the
 * connecting address when no proxy did) is a loopback address. Anything
 * missing or unclear is refused.
 *
 * This rests on the app listening on 127.0.0.1 only, which is how `npm start`
 * and the launchd service start it. Next.js keeps an X-Forwarded-For header a
 * client sent, so if the app were started on a network address (for example
 * `next start -H 0.0.0.0`), a machine on that network could send these
 * headers itself and pass as local. Do not expose the app that way.
 */
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);

function hostnameOf(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isLoopbackHost(host: string | null): boolean {
  if (!host) return false;
  const hostname = hostnameOf(host.trim());
  return hostname !== null && LOOPBACK_HOSTNAMES.has(hostname);
}

function isLoopbackAddress(address: string): boolean {
  const value = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (value === "::1") return true;
  const v4 = value.startsWith("::ffff:") ? value.slice(7) : value;
  return /^127(\.\d{1,3}){3}$/.test(v4);
}

/** True only for a request made directly from the machine that runs the app. */
export function isLoopbackRequest(headers: Headers): boolean {
  if (!isLoopbackHost(headers.get("host"))) return false;
  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost !== null && !forwardedHost.split(",").every((host) => isLoopbackHost(host))) return false;
  // RFC 7239 `Forwarded` and Tailscale's identity headers are only ever added by a proxy.
  if (headers.has("forwarded")) return false;
  for (const name of headers.keys()) {
    if (name.toLowerCase().startsWith("tailscale-")) return false;
  }
  const forwardedFor = headers.get("x-forwarded-for");
  if (!forwardedFor) return false;
  return forwardedFor.split(",").every(isLoopbackAddress);
}

/**
 * For a host-only form post: the request is local and the form was on a
 * page of this same local app, not on some other site open in the browser.
 */
export function isLocalFormPost(headers: Headers): boolean {
  if (!isLoopbackRequest(headers)) return false;
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  const origin = headers.get("origin");
  if (origin === null) return site === "same-origin";
  try {
    return new URL(origin).host.toLowerCase() === (headers.get("host") ?? "").trim().toLowerCase();
  } catch {
    return false;
  }
}

/** What everyone else gets: the page does not exist for them. */
export function hostOnlyResponse(): Response {
  return Response.json({ error: "Not found." }, { status: 404 });
}

/** The app's own address as the local browser sees it, for links back from the sign-in result page. */
export function localOrigin(headers: Headers): string {
  return `http://${(headers.get("host") ?? "127.0.0.1").trim()}`;
}
