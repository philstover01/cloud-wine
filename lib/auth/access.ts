/**
 * The one rule for what a request may reach, applied to every request by
 * `proxy.ts`:
 *
 * - host-only pages and routes (`/host/…`, `/api/host/…`) are served only to
 *   a browser on the machine that runs Cloud Wine, and need no pairing;
 * - the pairing page and route, and the app's icons and manifest, are open,
 *   because an unpaired phone has to be able to get that far;
 * - everything else needs a paired device.
 *
 * New pages and routes are covered without doing anything: they fall under
 * "everything else".
 */
import { getAccountFromHeaders, type SessionOptions } from "./index";
import { isLoopbackRequest } from "./host";

export type Access =
  /** Serve it. */
  | "allow"
  /** Host-only, and this is not the host: it does not exist. */
  | "not-found"
  /** A page, from an unpaired device: send it to the pairing page. */
  | "pair"
  /** A route, from an unpaired device. */
  | "unauthorized";

export const PAIR_PAGE = "/pair";

/** Nothing here shows household data. */
const OPEN_PATHS = new Set([
  PAIR_PAGE,
  "/api/pair",
  "/manifest.webmanifest",
  "/icon.png",
  "/apple-icon.png",
  "/favicon.ico",
]);
const OPEN_PREFIXES = ["/icons/"];

const under = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);

export function isHostOnlyPath(pathname: string): boolean {
  return under(pathname, "/host") || under(pathname, "/api/host");
}

export function isOpenPath(pathname: string): boolean {
  return OPEN_PATHS.has(pathname) || OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function decideAccess(pathname: string, headers: Headers, options: SessionOptions = {}): Access {
  // Compare paths the way the router will: case and a trailing slash must not open a way round.
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (isHostOnlyPath(path)) return isLoopbackRequest(headers) ? "allow" : "not-found";
  if (isOpenPath(path)) return "allow";
  if (getAccountFromHeaders(headers, options)) return "allow";
  return under(path, "/api") ? "unauthorized" : "pair";
}
