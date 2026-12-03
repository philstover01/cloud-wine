// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAccountFromHeaders, getSignedInAccount } from "@/lib/auth";
import { decideAccess } from "@/lib/auth/access";
import {
  MemberError,
  addLocalMember,
  createPairingCode,
  findMemberByName,
  listHousehold,
  pairWithCode,
  syncMembersFromSignIns,
  unpairDevice,
} from "@/lib/auth/members";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, deviceLabel, readCookie, sessionCookie } from "@/lib/auth/session";
import {
  PAIRING_CODE_TTL_MS,
  formatPairingCode,
  hashSecret,
  newPairingCode,
  newSessionToken,
  normalizePairingCode,
} from "@/lib/auth/tokens";
import { addResearch, createWine, getLatestResearch, listMembers } from "@/lib/db";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

let temp: TempDatabase;
let time: number;
const clock = () => new Date(time);
const advance = (ms: number) => void (time += ms);

beforeEach(() => {
  temp = openTempDatabase();
  time = Date.parse("2026-12-01T20:00:00.000Z");
});
afterEach(() => temp.cleanup());

const phone = (cookie?: string) =>
  new Headers({
    host: "mini.example-tailnet.ts.net",
    "x-forwarded-for": "100.101.102.103",
    "x-forwarded-proto": "https",
    ...(cookie ? { cookie } : {}),
  });
const withToken = (token: string) => phone(`other=1; ${SESSION_COOKIE}=${token}`);

function member(name = "Rosa") {
  return addLocalMember(temp.db, name, { env: {}, clock });
}

function pair(name = "Rosa") {
  const person = member(name);
  const { code } = createPairingCode(temp.db, person.id, clock);
  const pairing = pairWithCode(temp.db, code, "iPhone", clock);
  if (!pairing) throw new Error("pairing failed");
  return { person, code, ...pairing };
}

describe("pairing codes", () => {
  it("are eight unambiguous characters, shown in two groups", () => {
    for (let i = 0; i < 50; i += 1) {
      const code = newPairingCode();
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTVWXYZ2-9]{8}$/);
      expect(normalizePairingCode(formatPairingCode(code))).toBe(code);
    }
    expect(formatPairingCode("ABCD2345")).toBe("ABCD-2345");
    expect(new Set(Array.from({ length: 50 }, newPairingCode)).size).toBe(50);
  });

  it("are read whatever the case, spacing or dash", () => {
    expect(normalizePairingCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(normalizePairingCode("abcd 2345")).toBe("ABCD2345");
    for (const bad of ["", "ABCD234", "ABCD23456", "ABCD-234O", "ABCD-2341", null, undefined, 12345678, "A".repeat(100)]) {
      expect(normalizePairingCode(bad)).toBeNull();
    }
  });

  it("pair a device to the member the code was made for", () => {
    const { person, device, member: pairedTo, token } = pair();
    expect(pairedTo.id).toBe(person.id);
    expect(device.label).toBe("iPhone");
    expect(getAccountFromHeaders(withToken(token), { db: temp.db, clock })).toEqual({
      id: String(person.id),
      memberId: person.id,
      name: "Rosa",
      aiAccountId: null,
      deviceId: device.id,
    });
  });

  it("work once", () => {
    const { code } = pair();
    expect(pairWithCode(temp.db, code, "iPad", clock)).toBeNull();
    expect(listHousehold(temp.db)[0].devices).toHaveLength(1);
  });

  it("stop working after ten minutes", () => {
    const person = member();
    const { code, expiresAt } = createPairingCode(temp.db, person.id, clock);
    expect(expiresAt.getTime() - time).toBe(PAIRING_CODE_TTL_MS);

    advance(PAIRING_CODE_TTL_MS - 1);
    const late = createPairingCode(temp.db, member("Theo").id, clock);
    advance(1);
    expect(pairWithCode(temp.db, code, "iPhone", clock)).toBeNull();
    // A code made later is still good, and an expired one stays dead afterwards.
    expect(pairWithCode(temp.db, late.code, "iPhone", clock)?.member.name).toBe("Theo");
    expect(pairWithCode(temp.db, code, "iPhone", clock)).toBeNull();
    expect(listHousehold(temp.db).map((m) => m.devices.length)).toEqual([0, 1]);
  });

  it("are replaced by a newer code for the same person", () => {
    const person = member();
    const first = createPairingCode(temp.db, person.id, clock);
    const second = createPairingCode(temp.db, person.id, clock);
    expect(pairWithCode(temp.db, first.code, "iPhone", clock)).toBeNull();
    expect(pairWithCode(temp.db, second.code, "iPhone", clock)).not.toBeNull();
  });

  it("refuse a wrong code, and a code for nobody", () => {
    const person = member();
    const { code } = createPairingCode(temp.db, person.id, clock);
    const wrong = code.slice(0, 7) + (code[7] === "A" ? "B" : "A");
    expect(pairWithCode(temp.db, wrong, "iPhone", clock)).toBeNull();
    expect(pairWithCode(temp.db, "not a code", "iPhone", clock)).toBeNull();
    // The real code is untouched by the failed tries.
    expect(pairWithCode(temp.db, code, "iPhone", clock)).not.toBeNull();
    expect(() => createPairingCode(temp.db, 999, clock)).toThrow(MemberError);
  });

  it("are never stored, and neither are session tokens: only hashes", () => {
    const { code, token } = pair();
    const dump = JSON.stringify([
      temp.db.all("select * from pairing_codes"),
      temp.db.all("select * from devices"),
    ]);
    expect(dump).not.toContain(code);
    expect(dump).not.toContain(token);
    expect(dump).toContain(hashSecret("session", token));
    expect(hashSecret("session", token)).not.toBe(hashSecret("pairing-code", token));
  });
});

describe("unpaired access is refused", () => {
  const options = () => ({ db: temp.db, clock });

  it("sends an unpaired device's page requests to the pairing page and refuses its API requests", () => {
    for (const headers of [phone(), new Headers({ host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1" })]) {
      expect(decideAccess("/", headers, options())).toBe("pair");
      expect(decideAccess("/add", headers, options())).toBe("pair");
      expect(decideAccess("/wines/12", headers, options())).toBe("pair");
      expect(decideAccess("/api/photos", headers, options())).toBe("unauthorized");
      expect(decideAccess("/api/photos/2026/label.jpg", headers, options())).toBe("unauthorized");
      expect(decideAccess("/api/bottles", headers, options())).toBe("unauthorized");
      expect(decideAccess("/api", headers, options())).toBe("unauthorized");
    }
  });

  it("leaves only the pairing page, its route and the app icons open", () => {
    for (const path of ["/pair", "/pair/", "/api/pair", "/manifest.webmanifest", "/icon.png", "/apple-icon.png", "/icons/icon-192.png"]) {
      expect(decideAccess(path, phone(), options())).toBe("allow");
    }
    for (const path of ["/pairing", "/pair/extra", "/api/pair/extra", "/api/pairs", "/icons", "/host", "/api/hostile"]) {
      expect(decideAccess(path, phone(), options())).not.toBe("allow");
    }
  });

  it("does not accept a made-up, malformed or stale cookie", () => {
    const { token, device } = pair();
    const account = (cookie: string) => getAccountFromHeaders(phone(cookie), options());
    expect(account(`${SESSION_COOKIE}=${newSessionToken()}`)).toBeNull();
    expect(account(`${SESSION_COOKIE}=`)).toBeNull();
    expect(account(`${SESSION_COOKIE}=${token}x`)).toBeNull();
    expect(account(`${SESSION_COOKIE}=${hashSecret("session", token)}`)).toBeNull();
    expect(account(`${SESSION_COOKIE}=' or 1=1 --`)).toBeNull();
    expect(account(`not_${SESSION_COOKIE}=${token}`)).toBeNull();
    expect(account(`${SESSION_COOKIE}=${token}`)?.deviceId).toBe(device.id);
  });

  it("lets a paired device in everywhere except the host-only pages", async () => {
    const { token, person } = pair();
    expect(decideAccess("/", withToken(token), options())).toBe("allow");
    expect(decideAccess("/api/photos", withToken(token), options())).toBe("allow");
    expect(decideAccess("/host/members", withToken(token), options())).toBe("not-found");
    const request = new Request("https://mini.example-tailnet.ts.net/api/photos", { headers: withToken(token) });
    expect((await getSignedInAccount(request, options()))?.memberId).toBe(person.id);
    expect(await getSignedInAccount(new Request("https://mini.example-tailnet.ts.net/api/photos"), options())).toBeNull();
  });

  it("notes when a device was last used, at most once an hour", () => {
    const { token } = pair();
    const lastSeen = () => listHousehold(temp.db)[0].devices[0].lastSeenAt;
    const paired = lastSeen();
    advance(59 * 60 * 1000);
    getAccountFromHeaders(withToken(token), options());
    expect(lastSeen()).toBe(paired);
    advance(2 * 60 * 1000);
    getAccountFromHeaders(withToken(token), options());
    expect(lastSeen()).toBe(clock().toISOString());
  });
});

describe("unpairing", () => {
  it("stops that device's session at once and leaves other devices paired", () => {
    const first = pair("Rosa");
    const again = pairWithCode(temp.db, createPairingCode(temp.db, first.person.id, clock).code, "iPad", clock);
    const other = pair("Theo");
    const signedIn = (token: string) => getAccountFromHeaders(withToken(token), { db: temp.db, clock });

    expect(unpairDevice(temp.db, first.device.id)).toBe(true);
    expect(signedIn(first.token)).toBeNull();
    expect(decideAccess("/", withToken(first.token), { db: temp.db, clock })).toBe("pair");
    expect(signedIn(again!.token)?.name).toBe("Rosa");
    expect(signedIn(other.token)?.name).toBe("Theo");
    expect(listHousehold(temp.db).map((m) => m.devices.map((d) => d.label))).toEqual([["iPad"], ["iPhone"]]);

    expect(unpairDevice(temp.db, first.device.id)).toBe(false);
    expect(unpairDevice(temp.db, 999)).toBe(false);
  });
});

describe("household members", () => {
  const account = (id: string, email: string | null) => ({ id, email, signedIn: true, planUsage: true, savedAt: "" });

  it("are created by a completed sign-in, once each", async () => {
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    const created = await syncMembersFromSignIns(temp.db, { accounts: [account(a, "rosa@example.com")], clock });
    expect(created.map((m) => [m.name, m.accountId])).toEqual([["rosa@example.com", a]]);

    // Signing in again, or signing out, neither adds nor removes anyone.
    const next = await syncMembersFromSignIns(temp.db, {
      accounts: [{ ...account(a, "rosa@example.com"), signedIn: false }, account(b, null)],
      clock,
    });
    expect(next.map((m) => m.name)).toEqual(["ChatGPT account"]);
    expect(await syncMembersFromSignIns(temp.db, { accounts: [], clock })).toEqual([]);
    expect(listMembers(temp.db).map((m) => m.accountId)).toEqual([a, b]);
  });

  it("can be added by the local command with the stub or an API key, not with Sign in with ChatGPT", () => {
    expect(addLocalMember(temp.db, "  Rosa   Marin ", { env: {}, clock }).name).toBe("Rosa Marin");
    expect(addLocalMember(temp.db, "Theo", { env: { AI_PROVIDER: "openai" }, clock }).accountId).toBeNull();
    expect(() => addLocalMember(temp.db, "Sam", { env: { AI_PROVIDER: " ChatGPT " }, clock })).toThrow(/npm run signin/);
    expect(() => addLocalMember(temp.db, "   ", { env: {}, clock })).toThrow(MemberError);
    expect(() => addLocalMember(temp.db, "x".repeat(61), { env: {}, clock })).toThrow(MemberError);
    expect(listMembers(temp.db).map((m) => m.name)).toEqual(["Rosa Marin", "Theo"]);
    expect(findMemberByName(temp.db, "rosa marin")?.name).toBe("Rosa Marin");
    expect(findMemberByName(temp.db, "Rosa")).toBeNull();
  });

  it("are who research is recorded against", () => {
    const { token } = pair();
    const who = getAccountFromHeaders(withToken(token), { db: temp.db, clock })!;
    const wine = createWine(temp.db, { producer: "Hollow Oak", name: "Estate Red", vintage: 2020 });
    addResearch(temp.db, { wineId: wine.id, rung: 4, confidence: "low", reason: "Style rule.", createdBy: who.id });
    expect(getLatestResearch(temp.db, wine.id)?.createdBy).toBe(String(who.memberId));
  });
});

describe("the session cookie", () => {
  it("is http-only, long-lived, and secure whenever the device came over HTTPS", () => {
    const token = newSessionToken();
    const cookie = sessionCookie(token, phone());
    expect(cookie).toBe(`${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax; Secure`);
    expect(SESSION_MAX_AGE_SECONDS).toBeGreaterThanOrEqual(365 * 24 * 60 * 60);
    // A browser on the host itself uses plain http://127.0.0.1.
    expect(sessionCookie(token, new Headers({ host: "127.0.0.1:3000" }))).not.toContain("Secure");
  });

  it("is found among other cookies", () => {
    expect(readCookie("a=1; cw_session=abc; b=2", "cw_session")).toBe("abc");
    expect(readCookie("xcw_session=abc", "cw_session")).toBeNull();
    expect(readCookie(null, "cw_session")).toBeNull();
    expect(readCookie("nonsense", "cw_session")).toBeNull();
  });

  it("comes with a plain name for the device", () => {
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("iPhone");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari")).toBe("Android phone");
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("Mac");
    expect(deviceLabel(null)).toBe("Device");
  });
});
