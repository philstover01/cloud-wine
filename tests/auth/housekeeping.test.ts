// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as hostMove } from "@/app/api/host/move/route";
import { POST as hostRemove } from "@/app/api/host/remove/route";
import { getAccountFromHeaders } from "@/lib/auth";
import {
  addLocalMember,
  createPairingCode,
  listHousehold,
  looksLikeSamePerson,
  moveMemberDevices,
  moveOffers,
  pairWithCode,
  removeMember,
  syncMembersFromSignIns,
} from "@/lib/auth/members";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { closeDb, createMember, getDb } from "@/lib/db";
import { saveAccount } from "../ai-chatgpt/helpers";

// Removing a person, and moving a hand-added person's devices to the member
// who later signed in with ChatGPT. A real database in a throwaway DATA_DIR.
let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  closeDb();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-members-"));
  process.env.DATA_DIR = dataDir;
});
afterEach(() => {
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const ACCOUNT = "a".repeat(32);
const byHand = (name: string) => addLocalMember(getDb(), name, { env: {} });
const signedIn = (name: string, accountId = ACCOUNT) => createMember(getDb(), { name, accountId });
/** Pairs a device to the member and returns its Cookie header. */
const pair = (memberId: number, label = "iPhone") =>
  `${SESSION_COOKIE}=${pairWithCode(getDb(), createPairingCode(getDb(), memberId).code, label)!.token}`;
const whose = (cookie: string) => getAccountFromHeaders(new Headers({ cookie }), { db: getDb() });
const names = () => listHousehold(getDb()).map((member) => `${member.name}:${member.devices.length}`);

describe("removing a person from the household", () => {
  it("removes a person with no paired devices", () => {
    const sam = byHand("Sam");
    byHand("Rosa");
    expect(removeMember(getDb(), sam.id)).toMatchObject({ ok: true, unpaired: 0, member: { name: "Sam" } });
    expect(names()).toEqual(["Rosa:0"]);
  });

  it("refuses while the person has paired devices, and their devices keep working", () => {
    const sam = byHand("Sam");
    const cookie = pair(sam.id);
    pair(sam.id, "iPad");
    expect(removeMember(getDb(), sam.id)).toMatchObject({ ok: false, reason: "has-devices", devices: 2 });
    expect(names()).toEqual(["Sam:2"]);
    expect(whose(cookie)?.name).toBe("Sam");
  });

  it("removes the person and unpairs their devices once confirmed", () => {
    const sam = byHand("Sam");
    const rosa = byHand("Rosa");
    const samCookie = pair(sam.id);
    const rosaCookie = pair(rosa.id);
    expect(removeMember(getDb(), sam.id, { confirmed: true })).toMatchObject({ ok: true, unpaired: 1 });
    expect(names()).toEqual(["Rosa:1"]);
    expect(whose(samCookie)).toBeNull();
    expect(whose(rosaCookie)?.name).toBe("Rosa");
    expect(removeMember(getDb(), sam.id)).toEqual({ ok: false, reason: "unknown-member" });
  });

  it("refuses a person whose ChatGPT sign-in is still saved, confirmed or not", async () => {
    const account = await saveAccount(dataDir, { email: "rosa@example.com" });
    const [rosa] = await syncMembersFromSignIns(getDb(), { dataDir });
    expect(removeMember(getDb(), rosa.id, { confirmed: true, accounts: [{ id: account.id }] })).toMatchObject({
      ok: false,
      reason: "signed-in",
    });
    expect(names()).toEqual(["rosa@example.com:0"]);
    // With the sign-in gone from this computer, they can be removed like anyone else.
    expect(removeMember(getDb(), rosa.id, { accounts: [] })).toMatchObject({ ok: true });
  });

  it("says so when there is no such person", () => {
    expect(removeMember(getDb(), 41)).toEqual({ ok: false, reason: "unknown-member" });
  });
});

describe("moving a hand-added person's devices to the signed-in member", () => {
  it("moves every device; each stays paired and is the signed-in member's from then on", () => {
    const phil = byHand("Phil");
    const email = signedIn("phil@example.com");
    const phone = pair(phil.id);
    const tablet = pair(phil.id, "iPad");
    expect(whose(phone)).toMatchObject({ name: "Phil", aiAccountId: null });

    expect(moveMemberDevices(getDb(), phil.id, email.id)).toMatchObject({ ok: true, moved: 2 });
    expect(names()).toEqual(["Phil:0", "phil@example.com:2"]);
    for (const cookie of [phone, tablet]) {
      expect(whose(cookie)).toMatchObject({ name: "phil@example.com", memberId: email.id, aiAccountId: ACCOUNT });
    }
    // The hand-added name is left with nothing paired, and can now be removed without asking.
    expect(removeMember(getDb(), phil.id)).toMatchObject({ ok: true, unpaired: 0 });
  });

  it("moves only to a person who has signed in, and never to the same person", () => {
    const phil = byHand("Phil");
    const rosa = byHand("Rosa");
    const email = signedIn("phil@example.com");
    pair(phil.id);
    expect(moveMemberDevices(getDb(), phil.id, rosa.id)).toEqual({ ok: false, reason: "not-signed-in" });
    expect(moveMemberDevices(getDb(), email.id, email.id)).toEqual({ ok: false, reason: "same-member" });
    expect(moveMemberDevices(getDb(), phil.id, 99)).toEqual({ ok: false, reason: "unknown-member" });
    expect(names()).toEqual(["Phil:1", "Rosa:0", "phil@example.com:0"]);
  });
});

describe("who is offered a move", () => {
  it.each([
    ["Phil", "phil@example.com"],
    ["  phil ", "Phil@Example.com"],
    ["Phil", "phil.stover@example.com"],
    ["Phil Stover", "phil.stover@example.com"],
    ["phil_stover", "phil_stover@example.com"],
    ["phil@example.com", "phil@example.com"],
  ])("%j looks like %j", (hand, email) => {
    expect(looksLikeSamePerson(hand, email)).toBe(true);
  });

  it.each([
    ["Rosa", "phil@example.com"],
    ["Stover", "phil.stover@example.com"],
    ["Phil", "philippa@example.com"],
    ["", "phil@example.com"],
    ["Phil", "ChatGPT account"],
  ])("%j does not look like %j", (hand, email) => {
    expect(looksLikeSamePerson(hand, email)).toBe(false);
  });

  const offers = (usedHere?: number) =>
    moveOffers(getDb(), { usedHere }).map((offer) => `${offer.from.name} -> ${offer.to.name} (${offer.why})`);

  it("offers a hand-added member with the same name, once they have a device paired", () => {
    const phil = byHand("Phil");
    byHand("Rosa");
    signedIn("phil@example.com");
    expect(offers()).toEqual([]);
    pair(phil.id);
    expect(offers()).toEqual(["Phil -> phil@example.com (same-name)"]);
  });

  it("offers the member this host's browser is paired as, to a person who has just signed in", () => {
    const home = byHand("Home");
    const theo = signedIn("theo@example.com", "b".repeat(32));
    pair(home.id, "Mac");
    expect(offers()).toEqual([]);
    expect(offers(home.id)).toEqual(["Home -> theo@example.com (used-here)"]);
    // Once the signed-in person has a device of their own, the name has to match.
    pair(theo.id);
    expect(offers(home.id)).toEqual([]);
  });

  it("never offers a signed-in member's devices to someone else", () => {
    const rosa = signedIn("rosa@example.com");
    signedIn("rosa.vine@example.com", "c".repeat(32));
    pair(rosa.id);
    expect(offers(rosa.id)).toEqual([]);
  });

  it("is gone once the devices have moved", () => {
    const phil = byHand("Phil");
    const email = signedIn("phil@example.com");
    pair(phil.id);
    moveMemberDevices(getDb(), phil.id, email.id);
    expect(offers(phil.id)).toEqual([]);
  });
});

describe("the host's Remove and Move controls", () => {
  const HOST = "http://127.0.0.1:3000";
  const hostHeaders = { host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", origin: HOST, "sec-fetch-site": "same-origin" };
  const phoneHeaders = { host: "mini.example-tailnet.ts.net", "x-forwarded-for": "100.101.102.103", "x-forwarded-proto": "https" };
  const post = (address: string, fields: Record<string, string>, headers: Record<string, string> = hostHeaders) =>
    new Request(`${HOST}${address}`, { method: "POST", headers, body: new URLSearchParams(fields) });
  const where = (response: Response) => {
    expect(response.status).toBe(303);
    const url = new URL(response.headers.get("location")!);
    return url.pathname + url.search;
  };

  it("removes a person with no devices straight away", async () => {
    const sam = byHand("Sam");
    expect(where(await hostRemove(post("/api/host/remove", { member: String(sam.id) })))).toBe("/host/members?removed=0");
    expect(names()).toEqual([]);
  });

  it("asks first while the person has paired devices, and removes them once told to", async () => {
    const sam = byHand("Sam");
    const cookie = pair(sam.id);
    expect(where(await hostRemove(post("/api/host/remove", { member: String(sam.id) })))).toBe(`/host/members?remove=${sam.id}`);
    expect(whose(cookie)?.name).toBe("Sam");

    const confirmed = await hostRemove(post("/api/host/remove", { member: String(sam.id), confirm: "yes" }));
    expect(where(confirmed)).toBe("/host/members?removed=1");
    expect(whose(cookie)).toBeNull();
  });

  it("does not remove a person whose ChatGPT sign-in is saved here", async () => {
    await saveAccount(dataDir, { email: "rosa@example.com" });
    const [rosa] = await syncMembersFromSignIns(getDb());
    const response = await hostRemove(post("/api/host/remove", { member: String(rosa.id), confirm: "yes" }));
    expect(where(response)).toBe("/host/members?error=signed_in");
    expect(names()).toEqual(["rosa@example.com:0"]);
  });

  it("moves devices to the signed-in member", async () => {
    const phil = byHand("Phil");
    const email = signedIn("phil@example.com");
    const cookie = pair(phil.id);
    const response = await hostMove(post("/api/host/move", { from: String(phil.id), to: String(email.id) }));
    expect(where(response)).toBe(`/host/members?moved=1&to=${email.id}`);
    expect(whose(cookie)?.name).toBe("phil@example.com");
  });

  it("says it did not work for a person who is not there, or a move that makes no sense", async () => {
    const phil = byHand("Phil");
    const rosa = byHand("Rosa");
    for (const fields of [{ member: "99" }, { member: "abc" }, {} as Record<string, string>]) {
      expect(where(await hostRemove(post("/api/host/remove", fields)))).toBe("/host/members?error=failed");
    }
    const moves: Record<string, string>[] = [{ from: String(phil.id), to: String(rosa.id) }, { from: String(phil.id) }, { from: "0", to: "1" }];
    for (const fields of moves) {
      expect(where(await hostMove(post("/api/host/move", fields)))).toBe("/host/members?error=failed");
    }
    expect(names()).toEqual(["Phil:0", "Rosa:0"]);
  });

  it("is not there for a phone, or for a form on some other site", async () => {
    const phil = byHand("Phil");
    const email = signedIn("phil@example.com");
    pair(phil.id);
    const elsewhere = { ...hostHeaders, origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" };
    for (const headers of [phoneHeaders, elsewhere]) {
      const removed = await hostRemove(post("/api/host/remove", { member: String(phil.id), confirm: "yes" }, headers));
      const moved = await hostMove(post("/api/host/move", { from: String(phil.id), to: String(email.id) }, headers));
      expect(removed.status).toBe(404);
      expect(moved.status).toBe(404);
    }
    expect(names()).toEqual(["Phil:1", "phil@example.com:0"]);
  });
});
