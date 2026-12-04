// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as getResearch } from "@/app/api/research/route";
import { getAccountFromHeaders } from "@/lib/auth";
import { decideAccess } from "@/lib/auth/access";
import { DEMO_DEVICE_HASH, DEMO_DEVICE_LABEL, DEMO_MEMBER_NAME } from "@/lib/auth/demo";
import { addLocalMember, createPairingCode, listHousehold, pairWithCode, unpairDevice } from "@/lib/auth/members";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { isSessionToken } from "@/lib/auth/tokens";
import { closeDb, createWine, getDb, listWines } from "@/lib/db";
import { seedDemoCellar } from "@/lib/demo/seed";
import { proxy } from "@/proxy";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

/**
 * `npm run demo` opens without pairing, for a browser on the machine itself
 * and for nobody else; with demo mode off nothing is different.
 */

const DEMO = { CLOUD_WINE_DEMO: "1" };
const NOT_DEMO = {};

// A browser on the machine itself, by each of its names.
const onTheMachine: Record<string, Headers> = {
  "localhost": new Headers({ host: "localhost:3000", "x-forwarded-for": "::1" }),
  "127.0.0.1": new Headers({ host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1" }),
  "another port": new Headers({ host: "localhost:4000", "x-forwarded-for": "::ffff:127.0.0.1" }),
};
// Everyone else. The app listens on 127.0.0.1, so a phone arrives through a proxy on the same machine.
const fromElsewhere: Record<string, Headers> = {
  "a phone on the tailnet": new Headers({ host: "mini.example-tailnet.ts.net", "x-forwarded-for": "100.101.102.103", "x-forwarded-proto": "https" }),
  "a phone through Tailscale Serve": new Headers({
    host: "localhost:3000",
    "x-forwarded-for": "100.101.102.103",
    "x-forwarded-host": "mini.example-tailnet.ts.net",
    "tailscale-user-login": "someone@example.com",
  }),
  "a forwarded request that names a local address": new Headers({ host: "localhost:3000", "x-forwarded-for": "127.0.0.1", forwarded: "for=203.0.113.9" }),
  "a machine on the network": new Headers({ host: "192.168.1.20:3000", "x-forwarded-for": "192.168.1.31" }),
  "a request that says nothing about where it is from": new Headers({ host: "localhost:3000" }),
};

const PAGES = ["/", "/log", "/map", "/open", "/wines/1", "/add"];
const ROUTES = ["/api/research", "/api/bottles", "/api/wines/1"];

describe("the demo's member", () => {
  let temp: TempDatabase;
  beforeEach(() => {
    temp = openTempDatabase();
  });
  afterEach(() => temp.cleanup());

  it("is written by the seed: one person with one device", () => {
    expect(seedDemoCellar(temp.db)).toMatchObject({ seeded: true });
    const household = listHousehold(temp.db);
    expect(household).toHaveLength(1);
    expect(household[0]).toMatchObject({ name: DEMO_MEMBER_NAME, accountId: null });
    expect(household[0].devices).toHaveLength(1);
    expect(household[0].devices[0]).toMatchObject({ label: DEMO_DEVICE_LABEL, tokenHash: DEMO_DEVICE_HASH });
  });

  it("is not added to a database the seed leaves alone", () => {
    createWine(temp.db, { producer: "Our own", name: "House red", vintage: 2020, colour: "red" });
    expect(seedDemoCellar(temp.db)).toEqual({ seeded: false });
    expect(listHousehold(temp.db)).toEqual([]);

    // So a real cellar started with CLOUD_WINE_DEMO=1 by mistake still asks its own machine to pair.
    for (const headers of Object.values(onTheMachine)) {
      expect(decideAccess("/", headers, { db: temp.db, env: DEMO })).toBe("pair");
      expect(decideAccess("/api/bottles", headers, { db: temp.db, env: DEMO })).toBe("unauthorized");
    }
  });

  it("is added once, however often the seed runs", () => {
    seedDemoCellar(temp.db);
    seedDemoCellar(temp.db);
    expect(listHousehold(temp.db)).toHaveLength(1);
  });

  describe("in demo mode", () => {
    beforeEach(() => {
      seedDemoCellar(temp.db);
    });

    it.each(Object.entries(onTheMachine))("lets a browser on the machine itself (%s) in as the demo member", (_, headers) => {
      const options = { db: temp.db, env: DEMO };
      for (const address of [...PAGES, ...ROUTES]) expect(decideAccess(address, headers, options)).toBe("allow");

      const account = getAccountFromHeaders(headers, options);
      expect(account).toMatchObject({ name: DEMO_MEMBER_NAME, aiAccountId: null });
      const [demo] = listHousehold(temp.db);
      expect(account).toMatchObject({ memberId: demo.id, id: String(demo.id), deviceId: demo.devices[0].id });
    });

    it.each(Object.entries(fromElsewhere))("still sends %s to pair", (_, headers) => {
      const options = { db: temp.db, env: DEMO };
      for (const page of PAGES) expect(decideAccess(page, headers, options)).toBe("pair");
      for (const route of ROUTES) expect(decideAccess(route, headers, options)).toBe("unauthorized");
      expect(getAccountFromHeaders(headers, options)).toBeNull();
    });

    it("keeps host-only pages for the machine itself", () => {
      const options = { db: temp.db, env: DEMO };
      expect(decideAccess("/host/members", fromElsewhere["a phone on the tailnet"], options)).toBe("not-found");
      expect(decideAccess("/host/members", onTheMachine.localhost, options)).toBe("allow");
    });

    it("has no cookie that stands for the demo's device", () => {
      const phone = fromElsewhere["a phone on the tailnet"];
      for (const value of [DEMO_DEVICE_HASH, "the demo's own browser", DEMO_MEMBER_NAME, "A".repeat(43)]) {
        const headers = new Headers(phone);
        headers.set("cookie", `${SESSION_COOKIE}=${value}`);
        expect(getAccountFromHeaders(headers, { db: temp.db, env: DEMO })).toBeNull();
      }
      // What is stored is the hash of something that could never be a session token.
      expect(isSessionToken("the demo's own browser")).toBe(false);
    });

    it("leaves a device that was paired as someone its own member, on the machine and off it", () => {
      const rosa = addLocalMember(temp.db, "Rosa", { env: {} });
      const paired = pairWithCode(temp.db, createPairingCode(temp.db, rosa.id).code, "Mac");
      const cookie = `${SESSION_COOKIE}=${paired!.token}`;

      const local = new Headers(onTheMachine.localhost);
      local.set("cookie", cookie);
      expect(getAccountFromHeaders(local, { db: temp.db, env: DEMO })).toMatchObject({ name: "Rosa" });

      const phone = new Headers(fromElsewhere["a phone on the tailnet"]);
      phone.set("cookie", cookie);
      expect(getAccountFromHeaders(phone, { db: temp.db, env: DEMO })).toMatchObject({ name: "Rosa" });
    });

    it("asks the machine to pair again once the demo's device is unpaired on the household page", () => {
      const [demo] = listHousehold(temp.db);
      expect(unpairDevice(temp.db, demo.devices[0].id)).toBe(true);
      expect(decideAccess("/", onTheMachine.localhost, { db: temp.db, env: DEMO })).toBe("pair");
    });
  });

  describe("with demo mode off", () => {
    it.each([
      ["not set", NOT_DEMO],
      ["set to 0", { CLOUD_WINE_DEMO: "0" }],
      ["set to something else", { CLOUD_WINE_DEMO: "true" }],
    ])("sends a browser on the machine itself to pair (CLOUD_WINE_DEMO %s)", (_, env) => {
      // Even over the demo's own database, member and device included.
      seedDemoCellar(temp.db);
      for (const headers of Object.values(onTheMachine)) {
        for (const page of PAGES) expect(decideAccess(page, headers, { db: temp.db, env })).toBe("pair");
        for (const route of ROUTES) expect(decideAccess(route, headers, { db: temp.db, env })).toBe("unauthorized");
        expect(getAccountFromHeaders(headers, { db: temp.db, env })).toBeNull();
      }
    });

    it("does not open the database for a request with no session", () => {
      const never = () => {
        throw new Error("the database was opened");
      };
      const db = new Proxy({}, { get: never }) as TempDatabase["db"];
      expect(getAccountFromHeaders(onTheMachine.localhost, { db, env: NOT_DEMO })).toBeNull();
      expect(getAccountFromHeaders(fromElsewhere["a phone on the tailnet"], { db, env: DEMO })).toBeNull();
    });
  });
});

// The real proxy and a real route, reading CLOUD_WINE_DEMO and DATA_DIR as the running app does.
describe("the running demo", () => {
  let dataDir: string;
  const previous = { DATA_DIR: process.env.DATA_DIR, CLOUD_WINE_DEMO: process.env.CLOUD_WINE_DEMO };
  const put = (name: "DATA_DIR" | "CLOUD_WINE_DEMO", value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };

  beforeEach(() => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-demo-access-"));
    process.env.DATA_DIR = dataDir;
    process.env.CLOUD_WINE_DEMO = "1";
    seedDemoCellar(getDb());
  });
  afterEach(() => {
    closeDb();
    put("DATA_DIR", previous.DATA_DIR);
    put("CLOUD_WINE_DEMO", previous.CLOUD_WINE_DEMO);
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const LOCAL = "http://localhost:3000";
  const PHONE = "https://mini.example-tailnet.ts.net";
  const local = { host: "localhost:3000", "x-forwarded-for": "::1" };
  const phone = { host: "mini.example-tailnet.ts.net", "x-forwarded-for": "100.101.102.103", "x-forwarded-proto": "https" };
  const passedOn = (response: Response) => response.headers.get("x-middleware-next") === "1";

  it("shows the cellar to a browser on the machine itself, with no pairing", async () => {
    expect(passedOn(proxy(new NextRequest(`${LOCAL}/`, { headers: local })))).toBe(true);
    expect(passedOn(proxy(new NextRequest(`${LOCAL}/api/research`, { headers: local })))).toBe(true);

    const response = await getResearch(new Request(`${LOCAL}/api/research`, { headers: local }));
    expect(response.status).toBe(200);
    expect(listWines(getDb()).length).toBeGreaterThan(0);
  });

  it("sends a phone to pair, and its requests are refused by the proxy and by the route", async () => {
    const page = proxy(new NextRequest(`${PHONE}/`, { headers: phone }));
    expect(page.status).toBe(307);
    expect(new URL(page.headers.get("location")!).pathname).toBe("/pair");
    expect(proxy(new NextRequest(`${PHONE}/api/research`, { headers: phone })).status).toBe(401);
    expect((await getResearch(new Request(`${PHONE}/api/research`, { headers: phone }))).status).toBe(401);
  });

  it("sends the machine's own browser to pair once demo mode is off", async () => {
    delete process.env.CLOUD_WINE_DEMO;
    const page = proxy(new NextRequest(`${LOCAL}/`, { headers: local }));
    expect(page.status).toBe(307);
    expect(new URL(page.headers.get("location")!).pathname).toBe("/pair");
    expect(proxy(new NextRequest(`${LOCAL}/api/research`, { headers: local })).status).toBe(401);
    expect((await getResearch(new Request(`${LOCAL}/api/research`, { headers: local }))).status).toBe(401);
  });
});
