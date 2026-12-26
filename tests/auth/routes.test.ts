// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as hostPair } from "@/app/api/host/pair/route";
import { POST as hostUnpair } from "@/app/api/host/unpair/route";
import { POST as readLabel } from "@/app/api/labels/read/route";
import { POST as pairRoute } from "@/app/api/pair/route";
import { GET as getPhoto } from "@/app/api/photos/[year]/[name]/route";
import { POST as postPhoto } from "@/app/api/photos/route";
import { aiFetch } from "@/lib/ai/http";
import { addLocalMember, createPairingCode, listHousehold, pairWithCode, syncMembersFromSignIns } from "@/lib/auth/members";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { closeDb, getDb } from "@/lib/db";
import { config, proxy } from "@/proxy";
import { MODELS, RESPONSES, completed, json, mockFetch, saveAccount, sse } from "../ai-chatgpt/helpers";
import { jpegBytes } from "../photos/fixtures";

vi.mock("@/lib/ai/http", async (original) => ({ ...(await original<typeof import("@/lib/ai/http")>()), aiFetch: vi.fn() }));

// The real routes, the real proxy and a real database in a throwaway DATA_DIR.
let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  closeDb();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-auth-"));
  process.env.DATA_DIR = dataDir;
});
afterEach(() => {
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const PHONE = "https://mini.example-tailnet.ts.net";
const HOST = "http://127.0.0.1:3000";
const phoneHeaders = { host: "mini.example-tailnet.ts.net", "x-forwarded-for": "100.101.102.103", "x-forwarded-proto": "https" };
const hostHeaders = {
  host: "127.0.0.1:3000",
  "x-forwarded-for": "127.0.0.1",
  origin: HOST,
  "sec-fetch-site": "same-origin",
};

const form = (fields: Record<string, string>) => new URLSearchParams(fields);

function post(url: string, headers: Record<string, string>, fields: Record<string, string>) {
  return new Request(url, { method: "POST", headers, body: form(fields) });
}

function newCode(name = "Rosa") {
  const member = addLocalMember(getDb(), name, { env: {} });
  return { member, code: createPairingCode(getDb(), member.id).code };
}

/** Pair a phone through the route; returns its Cookie header. */
async function pairPhone(name = "Rosa") {
  const { member, code } = newCode(name);
  const response = await pairRoute(post(`${PHONE}/api/pair`, phoneHeaders, { code }));
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { member, code, response, cookie };
}

const throughProxy = (url: string, headers: Record<string, string>, method = "GET") =>
  proxy(new NextRequest(url, { method, headers }));
const passedOn = (response: Response) => response.headers.get("x-middleware-next") === "1";

describe("POST /api/pair", () => {
  it("pairs the device and leaves an http-only session cookie", async () => {
    const { response, cookie, member } = await pairPhone();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; `));
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toMatch(/Max-Age=\d{8}/);
    expect(cookie).not.toBe("");
    expect(listHousehold(getDb())[0]).toMatchObject({ id: member.id, devices: [{ label: "Device" }] });
  });

  it("refuses a wrong, missing or used code without setting a cookie", async () => {
    const { code } = await pairPhone();
    for (const fields of [{ code }, { code: "ABCD-2345" }, { code: "" }, {} as Record<string, string>]) {
      const response = await pairRoute(post(`${PHONE}/api/pair`, phoneHeaders, fields));
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/pair?error=code");
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    const noBody = await pairRoute(new Request(`${PHONE}/api/pair`, { method: "POST", headers: phoneHeaders }));
    expect(noBody.headers.get("location")).toBe("/pair?error=code");
    expect(listHousehold(getDb())[0].devices).toHaveLength(1);
  });
});

describe("the proxy in front of every page and route", () => {
  it("covers everything but the built scripts and styles", () => {
    expect(config.matcher).toEqual(["/((?!_next/static|_next/image).*)"]);
  });

  it("turns an unpaired device away", async () => {
    const page = throughProxy(`${PHONE}/`, phoneHeaders);
    expect(page.status).toBe(307);
    expect(new URL(page.headers.get("location")!).pathname).toBe("/pair");

    const api = throughProxy(`${PHONE}/api/photos/2026/label.jpg`, phoneHeaders);
    expect(api.status).toBe(401);
    expect((await api.json()).error).toMatch(/not paired/);
    expect(throughProxy(`${PHONE}/api/photos`, phoneHeaders, "POST").status).toBe(401);

    expect(passedOn(throughProxy(`${PHONE}/pair`, phoneHeaders))).toBe(true);
    expect(passedOn(throughProxy(`${PHONE}/api/pair`, phoneHeaders, "POST"))).toBe(true);
  });

  it("lets a paired device through, until it is unpaired", async () => {
    const { cookie } = await pairPhone();
    const paired = { ...phoneHeaders, cookie };
    expect(passedOn(throughProxy(`${PHONE}/`, paired))).toBe(true);
    expect(passedOn(throughProxy(`${PHONE}/api/photos`, paired, "POST"))).toBe(true);

    const device = listHousehold(getDb())[0].devices[0];
    const unpair = await hostUnpair(post(`${HOST}/api/host/unpair`, hostHeaders, { device: String(device.id) }));
    expect(unpair.headers.get("location")).toBe(`${HOST}/host/members?unpaired=1`);
    expect(throughProxy(`${PHONE}/`, paired).status).toBe(307);
    expect(throughProxy(`${PHONE}/api/photos`, paired, "POST").status).toBe(401);
  });

  it("serves host-only pages and routes only on the machine itself, paired or not", async () => {
    const { cookie } = await pairPhone();
    for (const target of ["/host/members", "/host/signin", "/api/host/pair", "/api/host/unpair", "/api/host/signin", "/api/host/signout", "/HOST/members", "/host"]) {
      for (const headers of [phoneHeaders, { ...phoneHeaders, cookie }, { host: "127.0.0.1:3000", "x-forwarded-for": "100.101.102.103" }, { ...hostHeaders, "tailscale-user-login": "someone@example.com" }]) {
        const response = throughProxy(`${PHONE}${target}`, headers);
        expect(response.status).toBe(404);
      }
      expect(passedOn(throughProxy(`${HOST}${target}`, hostHeaders))).toBe(true);
    }
  });
});

describe("the photo routes, with the real sign-in check", () => {
  it("refuse an unpaired device and serve a paired one", async () => {
    const upload = (headers: Record<string, string>) => {
      const body = new FormData();
      body.append("photo", new Blob([jpegBytes(400)], { type: "image/jpeg" }), "label.jpg");
      return postPhoto(new Request(`${PHONE}/api/photos`, { method: "POST", body, headers }));
    };
    expect((await upload({})).status).toBe(401);
    expect((await upload({ cookie: `${SESSION_COOKIE}=${"A".repeat(43)}` })).status).toBe(401);

    const { cookie } = await pairPhone();
    const stored = await upload({ cookie });
    expect(stored.status).toBe(201);
    const { id } = (await stored.json()) as { id: string };
    const [year, name] = id.split("/");
    const fetchPhoto = (headers: Record<string, string>) =>
      getPhoto(new Request(`${PHONE}/api/photos/${id}`, { headers }), { params: Promise.resolve({ year, name }) });
    expect((await fetchPhoto({ cookie })).status).toBe(200);
    expect((await fetchPhoto({})).status).toBe(401);
  });
});

describe("host-only routes refuse requests that are not from the machine itself", () => {
  it("POST /api/host/pair makes a code only for a local form post", async () => {
    const { member } = newCode();
    const fields = { member: String(member.id) };
    const codes = () => getDb().all<{ n: number }>("select count(*) as n from pairing_codes where used_at is null")[0].n;
    expect(codes()).toBe(1);

    const refused = [
      phoneHeaders,
      { ...phoneHeaders, origin: PHONE, "sec-fetch-site": "same-origin" },
      { host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1, 100.101.102.103", origin: HOST },
      { ...hostHeaders, "x-forwarded-host": "mini.example-tailnet.ts.net" },
      // Another site open in the host's own browser.
      { ...hostHeaders, origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" },
      { host: "192.168.1.20:3000", "x-forwarded-for": "192.168.1.31", origin: "http://192.168.1.20:3000" },
    ];
    for (const headers of refused) {
      const response = await hostPair(post(`${PHONE}/api/host/pair`, headers, fields));
      expect(response.status).toBe(404);
      expect(response.headers.get("location")).toBeNull();
    }

    const made = await hostPair(post(`${HOST}/api/host/pair`, hostHeaders, fields));
    expect(made.status).toBe(303);
    const shown = new URL(made.headers.get("location")!);
    expect(shown.origin + shown.pathname).toBe(`${HOST}/host/members`);
    expect(shown.searchParams.get("member")).toBe(String(member.id));
    // The code shown pairs a phone as that member.
    const paired = await pairRoute(post(`${PHONE}/api/pair`, phoneHeaders, { code: shown.searchParams.get("code")! }));
    expect(paired.headers.get("set-cookie")).toContain(SESSION_COOKIE);
    expect(listHousehold(getDb())[0].devices).toHaveLength(1);
  });

  it("POST /api/host/pair says so when the person does not exist", async () => {
    for (const fields of [{ member: "999" }, { member: "abc" }, {} as Record<string, string>]) {
      const response = await hostPair(post(`${HOST}/api/host/pair`, hostHeaders, fields));
      expect(response.headers.get("location")).toBe(`${HOST}/host/members?error=failed`);
    }
  });

  it("POST /api/host/unpair unpairs only for a local form post", async () => {
    await pairPhone();
    const device = String(listHousehold(getDb())[0].devices[0].id);
    for (const headers of [phoneHeaders, { ...hostHeaders, origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" }]) {
      expect((await hostUnpair(post(`${PHONE}/api/host/unpair`, headers, { device }))).status).toBe(404);
    }
    expect(listHousehold(getDb())[0].devices).toHaveLength(1);

    const missing = await hostUnpair(post(`${HOST}/api/host/unpair`, hostHeaders, { device: "999" }));
    expect(missing.headers.get("location")).toBe(`${HOST}/host/members?error=failed`);
    await hostUnpair(post(`${HOST}/api/host/unpair`, hostHeaders, { device }));
    expect(listHousehold(getDb())[0].devices).toHaveLength(0);
  });
});

describe("POST /api/labels/read with Sign in with ChatGPT", () => {
  const previousProvider = process.env.AI_PROVIDER;
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (previousProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = previousProvider;
  });

  it("reads the label on the plan of the member whose device asked, or not at all", async () => {
    const label = JSON.stringify({ producer: "Hollow Oak", name: "Estate Red", vintage: 2020, appellation: null, region: null, country: null, grapes: [], colour: "red", style: "still" });
    const mock = mockFetch({
      [MODELS]: () => json({ models: [{ slug: "model-alpha", display_name: "Alpha", visibility: "list" }] }),
      [RESPONSES]: () => sse(completed(label)),
    });
    vi.mocked(aiFetch).mockImplementation(mock.fetch);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const expiresAt = "2099-01-01T00:00:00.000Z";
    await saveAccount(dataDir, { sub: "sub-rosa", email: "rosa@example.com", accessToken: "access-rosa", refreshToken: "refresh-rosa", expiresAt });
    await saveAccount(dataDir, { sub: "sub-theo", email: "theo@example.com", accessToken: "access-theo", refreshToken: "refresh-theo", expiresAt });
    const theo = (await syncMembersFromSignIns(getDb())).find((m) => m.name === "theo@example.com")!;
    // Sam was added by hand while the provider was the stub, and never signed in.
    const sam = addLocalMember(getDb(), "Sam", { env: {} });
    const cookieFor = (memberId: number) =>
      `${SESSION_COOKIE}=${pairWithCode(getDb(), createPairingCode(getDb(), memberId).code, "iPhone")!.token}`;
    const theoCookie = cookieFor(theo.id);
    const samCookie = cookieFor(sam.id);

    const body = new FormData();
    body.append("photo", new Blob([jpegBytes(400)], { type: "image/jpeg" }), "label.jpg");
    const stored = await postPhoto(new Request(`${PHONE}/api/photos`, { method: "POST", body, headers: { cookie: theoCookie } }));
    const { id: photoId } = (await stored.json()) as { id: string };
    const read = (cookie: string) =>
      readLabel(new Request(`${PHONE}/api/labels/read`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ photoId }) }));

    process.env.AI_PROVIDER = "chatgpt";
    const fromTheo = await read(theoCookie);
    expect(fromTheo.status).toBe(200);
    expect((await fromTheo.json()).details.producer).toBe("Hollow Oak");
    const bearers = [...mock.calls(MODELS), ...mock.calls(RESPONSES)].map((call) => call.headers.authorization);
    expect(bearers).toEqual(["Bearer access-theo", "Bearer access-theo"]);

    mock.fn.mockClear();
    const fromSam = await read(samCookie);
    // Sam has not signed in: the phone is told so, in plain words, and nobody's plan is used.
    expect(fromSam.status).toBe(403);
    expect(await fromSam.json()).toEqual({
      error:
        "Label reading is off for you until you sign in with ChatGPT on the computer that runs Cloud Wine.",
      reason: "sign_in",
    });
    expect(mock.fn).not.toHaveBeenCalled();

    // Theo signs out on the host: his phone is told to sign in again, not that the label was unreadable.
    await saveAccount(dataDir, { sub: "sub-theo", email: "theo@example.com", accessToken: null, refreshToken: null, expiresAt: null });
    const afterSignOut = await read(theoCookie);
    expect(afterSignOut.status).toBe(403);
    expect((await afterSignOut.json()).error).toBe(
      "Label reading is off for you until you sign in with ChatGPT again on the computer that runs Cloud Wine.",
    );
    expect(mock.fn).not.toHaveBeenCalled();
  });
});
