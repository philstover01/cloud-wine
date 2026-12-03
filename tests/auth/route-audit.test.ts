// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isHostOnlyPath, isOpenPath } from "@/lib/auth/access";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { closeDb } from "@/lib/db";
import { proxy } from "@/proxy";

/**
 * Walks `app/` and `public/` for everything the app serves and checks that an
 * unpaired device can reach none of it, except the short list below. A new
 * page or route is picked up by the walk without touching this file, and a
 * new route that forgets to ask who is calling fails here.
 */

/** Everything an unpaired device may fetch. Adding to this list is a decision, not a chore. */
const OPEN_TO_UNPAIRED = [
  "/api/pair",
  "/apple-icon.png",
  "/icon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/manifest.webmanifest",
  "/pair",
];

const ROOT = path.resolve(__dirname, "../..");
const APP = path.join(ROOT, "app");
const PUBLIC = path.join(ROOT, "public");
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;

type Served = { address: string; kind: "page" | "route" | "file"; file: string; params: Record<string, string | string[]> };

function filesUnder(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(directory, entry.name);
      return entry.isDirectory() ? filesUnder(full) : [full];
    })
    .sort();
}

/** `app/api/wines/[id]/route.ts` → `/api/wines/1`, with the values that stand in for its parameters. */
function addressOf(folder: string): { address: string; params: Record<string, string | string[]> } {
  const params: Record<string, string | string[]> = {};
  const parts: string[] = [];
  for (const segment of folder.split(path.sep).filter(Boolean)) {
    if (/^\(.*\)$/.test(segment)) continue; // A route group is not part of the address.
    const many = /^\[{1,2}\.\.\.(.+?)\]{1,2}$/.exec(segment);
    const one = /^\[(.+)\]$/.exec(segment);
    if (many) {
      params[many[1]] = ["1"];
      parts.push("1");
    } else if (one) {
      params[one[1]] = "1";
      parts.push("1");
    } else {
      parts.push(segment);
    }
  }
  return { address: `/${parts.join("/")}`, params };
}

/** File names Next serves by convention, and the address each one is served at. */
const CONVENTIONS: [RegExp, (name: string) => string | null, Served["kind"]][] = [
  [/^page\.(tsx|ts|jsx|js|mdx)$/, () => "", "page"],
  [/^route\.(ts|js)$/, () => "", "route"],
  [/^manifest\.(ts|js|json|webmanifest)$/, () => "manifest.webmanifest", "file"],
  [/^robots\.(ts|js|txt)$/, () => "robots.txt", "file"],
  [/^sitemap\.(ts|js|xml)$/, () => "sitemap.xml", "file"],
  [/^favicon\.ico$/, (name) => name, "file"],
  [/^(icon|apple-icon|opengraph-image|twitter-image)\d*\.(png|jpg|jpeg|gif|svg|ico)$/, (name) => name, "file"],
  [/^(icon|apple-icon|opengraph-image|twitter-image)\d*\.(tsx|ts|jsx|js)$/, (name) => name.replace(/\.[^.]+$/, ""), "file"],
];

function everythingServed(): Served[] {
  const served: Served[] = [];
  for (const file of filesUnder(APP)) {
    const name = path.basename(file);
    const match = CONVENTIONS.find(([pattern]) => pattern.test(name));
    if (!match) continue;
    const { address, params } = addressOf(path.relative(APP, path.dirname(file)));
    const tail = match[1](name);
    served.push({ address: tail ? `${address === "/" ? "" : address}/${tail}` : address, kind: match[2], file, params });
  }
  for (const file of filesUnder(PUBLIC)) {
    served.push({ address: `/${path.relative(PUBLIC, file).split(path.sep).join("/")}`, kind: "file", file, params: {} });
  }
  return served.sort((a, b) => a.address.localeCompare(b.address));
}

const served = everythingServed();
const handlers = served.filter((one) => one.kind === "route");

// A phone on the tailnet: never the machine itself.
const PHONE = "https://mini.example-tailnet.ts.net";
const phoneHeaders = { host: "mini.example-tailnet.ts.net", "x-forwarded-for": "100.101.102.103", "x-forwarded-proto": "https" };
/** No cookie; a cookie that is not a session; a well-formed session nobody was given. */
const UNPAIRED: Record<string, Record<string, string>> = {
  "no cookie": phoneHeaders,
  "a made-up cookie": { ...phoneHeaders, cookie: `${SESSION_COOKIE}=let-me-in` },
  "a session that was never paired": { ...phoneHeaders, cookie: `${SESSION_COOKIE}=${"A".repeat(43)}` },
};

const passedOn = (response: Response) => response.headers.get("x-middleware-next") === "1";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;
beforeAll(() => {
  closeDb();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-audit-"));
  process.env.DATA_DIR = dataDir;
});
afterAll(() => {
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("what the app serves", () => {
  it("is found by the walk", () => {
    // If the walk stopped finding things, every check below would pass on nothing.
    const addresses = served.map((one) => one.address);
    expect(addresses).toEqual(expect.arrayContaining(["/", "/import", "/log", "/api/import", "/api/bottles", "/api/wines/1", "/api/photos/1/1", "/host/members", "/api/host/pair", "/pair"]));
    expect(handlers.length).toBeGreaterThanOrEqual(15);
    expect(new Set(addresses).size).toBe(addresses.length);
  });

  it("reads an address off a folder the way the router does", () => {
    expect(addressOf(path.join("api", "wines", "[id]", "research"))).toEqual({ address: "/api/wines/1/research", params: { id: "1" } });
    expect(addressOf(path.join("(cellar)", "wines", "[...rest]"))).toEqual({ address: "/wines/1", params: { rest: ["1"] } });
    expect(addressOf("")).toEqual({ address: "/", params: {} });
  });

  it("is open to an unpaired device only where this list says so", () => {
    const open = served.filter((one) => isOpenPath(one.address) && !isHostOnlyPath(one.address)).map((one) => one.address);
    expect(open).toEqual(OPEN_TO_UNPAIRED);
  });
});

describe("an unpaired device", () => {
  it.each(served.map((one) => [one.address, one] as const))("gets nothing from %s past the proxy", (address, one) => {
    for (const [, headers] of Object.entries(UNPAIRED)) {
      for (const method of one.kind === "route" ? METHODS : (["GET"] as const)) {
        const response = proxy(new NextRequest(`${PHONE}${address}`, { method, headers }));
        if (OPEN_TO_UNPAIRED.includes(address)) {
          expect(passedOn(response)).toBe(true);
          continue;
        }
        expect(passedOn(response)).toBe(false);
        if (isHostOnlyPath(address)) expect(response.status).toBe(404);
        else if (address.startsWith("/api/")) expect(response.status).toBe(401);
        else {
          expect(response.status).toBe(307);
          expect(new URL(response.headers.get("location")!).pathname).toBe("/pair");
        }
      }
    }
  });

  // The proxy is the gate; each route also asks who is calling, so a route is
  // not left open by a change to the proxy's matcher or to how the app is run.
  it.each(handlers.map((one) => [one.address, one] as const))("is refused by the %s route itself", async (address, one) => {
    const route = (await import(/* @vite-ignore */ one.file)) as Record<string, unknown>;
    const exported = METHODS.filter((method) => typeof route[method] === "function");
    expect(exported.length).toBeGreaterThan(0);
    if (OPEN_TO_UNPAIRED.includes(address)) return;

    for (const method of exported) {
      for (const [who, headers] of Object.entries(UNPAIRED)) {
        const hasBody = method !== "GET" && method !== "HEAD";
        const request = new Request(`${PHONE}${address}`, {
          method,
          headers: hasBody ? { ...headers, "content-type": "application/json" } : headers,
          body: hasBody ? "{}" : undefined,
        });
        const handler = route[method] as (request: Request, context: { params: Promise<unknown> }) => Promise<Response>;
        const response = await handler(request, { params: Promise.resolve(one.params) });
        expect(`${method} ${address} with ${who}: ${response.status}`).toBe(
          `${method} ${address} with ${who}: ${isHostOnlyPath(address) ? 404 : 401}`,
        );
      }
    }
  });
});
