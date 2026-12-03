// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isLocalFormPost, isLoopbackRequest } from "@/lib/auth/host";

const mocks = vi.hoisted(() => ({
  startHostSignIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/lib/ai/chatgpt", async (original) => ({
  ...(await original<typeof import("@/lib/ai/chatgpt")>()),
  startHostSignIn: mocks.startHostSignIn,
  signOut: mocks.signOut,
}));

import { POST as startSignIn } from "@/app/api/host/signin/route";
import { POST as postSignOut } from "@/app/api/host/signout/route";

const local = (extra: Record<string, string> = {}) =>
  new Headers({ host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "127.0.0.1:3000", ...extra });

describe("isLoopbackRequest", () => {
  it.each([
    ["127.0.0.1", "127.0.0.1"],
    ["localhost:3000", "::1"],
    ["[::1]:3000", "::ffff:127.0.0.1"],
  ])("accepts a direct request to %s from %s", (host, from) => {
    expect(isLoopbackRequest(new Headers({ host, "x-forwarded-for": from }))).toBe(true);
  });

  it.each<[string, Record<string, string>]>([
    ["a phone through Tailscale Serve", { host: "mini.example-tailnet.ts.net", "x-forwarded-for": "100.101.102.103", "x-forwarded-host": "mini.example-tailnet.ts.net", "tailscale-user-login": "someone@example.com" }],
    ["a proxied request that kept a local Host", { host: "127.0.0.1:3000", "x-forwarded-for": "100.101.102.103" }],
    ["a forged loopback hop ahead of a real one", { host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1, 100.101.102.103" }],
    ["a forwarded host that is not local", { host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "mini.example-tailnet.ts.net" }],
    ["a Tailscale identity header", { host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", "tailscale-user-name": "Someone" }],
    ["a Forwarded header", { host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", forwarded: "for=127.0.0.1" }],
    ["the LAN address", { host: "192.168.1.20:3000", "x-forwarded-for": "192.168.1.31" }],
    ["a look-alike host name (DNS rebinding)", { host: "127.0.0.1.example.com", "x-forwarded-for": "127.0.0.1" }],
    ["no connecting address at all", { host: "127.0.0.1:3000" }],
    ["no Host header", { "x-forwarded-for": "127.0.0.1" }],
  ])("refuses %s", (_name, headers) => {
    expect(isLoopbackRequest(new Headers(headers))).toBe(false);
  });
});

describe("isLocalFormPost", () => {
  it("accepts a form on the local app, and refuses one posted from another site", () => {
    expect(isLocalFormPost(local({ origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isLocalFormPost(local({ origin: "http://127.0.0.1:3000" }))).toBe(true);
    expect(isLocalFormPost(local({ origin: "https://example.com", "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isLocalFormPost(local({ origin: "http://127.0.0.1:8080", "sec-fetch-site": "same-site" }))).toBe(false);
    expect(isLocalFormPost(local({ origin: "null" }))).toBe(false);
    expect(isLocalFormPost(local())).toBe(false);
  });
});

const post = (url: string, headers: Headers, form: Record<string, string> = {}) =>
  new Request(url, { method: "POST", headers, body: new URLSearchParams(form) });
const fromLocalPage = () => local({ origin: "http://127.0.0.1:3000", "sec-fetch-site": "same-origin" });
const fromPhone = () =>
  new Headers({ host: "mini.example-tailnet.ts.net", "x-forwarded-for": "100.101.102.103", origin: "https://mini.example-tailnet.ts.net" });
const ACCOUNT = "a".repeat(32);

describe("host-only routes", () => {
  beforeEach(() => {
    mocks.startHostSignIn.mockReset();
    mocks.signOut.mockReset();
  });

  it("refuse requests that are not from the machine itself, and do nothing", async () => {
    for (const handler of [startSignIn, postSignOut]) {
      const response = await handler(post("http://127.0.0.1:3000/api/host/x", fromPhone(), { account: ACCOUNT }));
      expect(response.status).toBe(404);
    }
    const crossSite = local({ origin: "https://example.com", "sec-fetch-site": "cross-site" });
    expect((await postSignOut(post("http://127.0.0.1:3000/api/host/signout", crossSite, { account: ACCOUNT }))).status).toBe(404);
    expect(mocks.startHostSignIn).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("start a sign-in for a local browser and send it to ChatGPT", async () => {
    mocks.startHostSignIn.mockResolvedValue({ authorizeUrl: "https://auth.openai.com/api/accounts/authorize?state=s" });
    const response = await startSignIn(post("http://127.0.0.1:3000/api/host/signin", fromLocalPage()));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://auth.openai.com/api/accounts/authorize?state=s");
    expect(mocks.startHostSignIn).toHaveBeenCalledWith({ accountId: undefined, returnTo: "http://127.0.0.1:3000/host/signin" });

    await startSignIn(post("http://127.0.0.1:3000/api/host/signin", fromLocalPage(), { account: ACCOUNT }));
    expect(mocks.startHostSignIn).toHaveBeenLastCalledWith({ accountId: ACCOUNT, returnTo: "http://127.0.0.1:3000/host/signin" });
  });

  it("sign an account out for a local browser and say whether ChatGPT confirmed it", async () => {
    mocks.signOut.mockResolvedValueOnce({ revoked: true }).mockResolvedValueOnce({ revoked: false });
    const request = () => post("http://127.0.0.1:3000/api/host/signout", fromLocalPage(), { account: ACCOUNT });
    expect((await postSignOut(request())).headers.get("location")).toBe("http://127.0.0.1:3000/host/signin?signedout=confirmed");
    expect((await postSignOut(request())).headers.get("location")).toBe("http://127.0.0.1:3000/host/signin?signedout=unconfirmed");
    expect(mocks.signOut).toHaveBeenCalledWith(ACCOUNT);

    const bad = await postSignOut(post("http://127.0.0.1:3000/api/host/signout", fromLocalPage(), { account: "../x" }));
    expect(bad.headers.get("location")).toContain("error=failed");
  });
});

describe("how the app is started", () => {
  it("listens on 127.0.0.1 only, which the host-only check relies on", () => {
    const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
    expect(scripts.start).toContain("-H 127.0.0.1");
  });
});
