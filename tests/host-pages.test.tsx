import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The browser on the computer that runs Cloud Wine; a test sets its cookie.
const browser = vi.hoisted(() => ({ cookie: "" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "127.0.0.1:3000", "x-forwarded-for": "127.0.0.1", cookie: browser.cookie }),
}));

import HostMembersPage from "@/app/host/members/page";
import HostSignInPage from "@/app/host/signin/page";
import { addLocalMember, createPairingCode, pairWithCode, syncMembersFromSignIns } from "@/lib/auth/members";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { closeDb, getDb, listMembers } from "@/lib/db";
import { saveAccount } from "./ai-chatgpt/helpers";

// The host's household and sign-in pages over a real database in a throwaway DATA_DIR.
let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  closeDb();
  browser.cookie = "";
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-host-pages-"));
  process.env.DATA_DIR = dataDir;
});
afterEach(() => {
  cleanup();
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const members = async (params: Record<string, string> = {}) => render(await HostMembersPage({ searchParams: Promise.resolve(params) }));
const signIn = async () => render(await HostSignInPage({ searchParams: Promise.resolve({}) }));
const byHand = (name: string) => addLocalMember(getDb(), name, { env: {} });
const pair = (memberId: number, label = "iPhone") =>
  `${SESSION_COOKIE}=${pairWithCode(getDb(), createPairingCode(getDb(), memberId).code, label)!.token}`;
/** Someone who has signed in with ChatGPT on this computer. */
async function signedIn(email: string, sub = "sub-one") {
  await saveAccount(dataDir, { sub, email });
  await syncMembersFromSignIns(getDb());
}
const fieldsOf = (form: HTMLFormElement) => Object.fromEntries(new FormData(form).entries());

describe("the household page: removing a person", () => {
  it("has a Remove control for a person added by hand, and none for one whose ChatGPT sign-in is saved here", async () => {
    const sam = byHand("Sam");
    await signedIn("rosa@example.com");
    await members();

    const remove = screen.getByRole("button", { name: "Remove Sam from the household" });
    const form = remove.closest("form")!;
    expect(form).toHaveAttribute("action", "/api/host/remove");
    expect(form).toHaveAttribute("method", "post");
    expect(fieldsOf(form)).toEqual({ member: String(sam.id) });
    expect(remove).toHaveClass("min-h-11");
    expect(screen.queryByRole("button", { name: /Remove rosa@example.com/ })).toBeNull();
  });

  it("asks before removing a person who still has paired devices", async () => {
    const sam = byHand("Sam");
    pair(sam.id);
    pair(sam.id, "iPad");
    await members({ remove: String(sam.id) });

    const question = screen.getByRole("alert");
    expect(question).toHaveTextContent("Remove Sam?");
    expect(question).toHaveTextContent("Their 2 devices are still paired. They will be unpaired and asked for a pairing code next time.");
    expect(question).toHaveTextContent("The cellar is not changed.");
    const yes = within(question).getByRole("button", { name: "Remove and unpair" });
    expect(fieldsOf(yes.closest("form")!)).toEqual({ member: String(sam.id), confirm: "yes" });
    expect(within(question).getByRole("link", { name: "Keep" })).toHaveAttribute("href", "/host/members");
  });

  it("does not ask about a person with nothing paired, or one who is not there", async () => {
    const sam = byHand("Sam");
    await members({ remove: String(sam.id) });
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    await members({ remove: "99" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says what happened afterwards", async () => {
    byHand("Rosa");
    await members({ removed: "2" });
    expect(screen.getByRole("status")).toHaveTextContent("Removed from the household. Their 2 devices will be asked for a pairing code next time.");
    cleanup();
    await members({ removed: "0" });
    expect(screen.getByRole("status")).toHaveTextContent(/^Removed from the household\.$/);
    cleanup();
    await members({ error: "signed_in" });
    expect(screen.getByRole("alert")).toHaveTextContent("A person who joined by signing in with ChatGPT cannot be removed here yet.");
  });
});

describe("after signing in with ChatGPT: devices paired to a hand-added member", () => {
  it("offers to move them when the hand-added member has the same name", async () => {
    const phil = byHand("Phil");
    byHand("Rosa");
    pair(phil.id);
    await signedIn("phil@example.com");
    await members();

    const move = screen.getByRole("button", { name: "Move Phil's devices to phil@example.com" });
    const form = move.closest("form")!;
    expect(form).toHaveAttribute("action", "/api/host/move");
    expect(form).toHaveTextContent("Phil was added by hand and looks like the same person.");
    expect(form).toHaveTextContent("iPhone is paired to Phil.");
    expect(form).toHaveTextContent("Nothing needs pairing again.");
    const fields = fieldsOf(form);
    expect(fields.from).toBe(String(phil.id));
    expect(Number(fields.to)).not.toBe(phil.id);
    expect(screen.getAllByRole("button", { name: /^Move / })).toHaveLength(1);
  });

  it("offers the member this browser is paired as to a person who has just signed in, on the sign-in page too", async () => {
    const home = byHand("Home");
    browser.cookie = pair(home.id, "Mac");
    await signedIn("theo@example.com");

    await signIn();
    const move = screen.getByRole("button", { name: "Move Home's devices to theo@example.com" });
    expect(move.closest("form")).toHaveTextContent("This browser is paired as Home, who was added by hand.");
    cleanup();

    // From another browser on the host, with a different name, there is nothing to go on.
    browser.cookie = "";
    await signIn();
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
  });

  it("offers nothing when the hand-added member has no devices, or nobody has signed in", async () => {
    byHand("Phil");
    await signedIn("phil@example.com");
    await members();
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
    cleanup();

    closeDb();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.mkdirSync(dataDir);
    pair(byHand("Phil").id);
    await members();
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
  });

  it("says where the devices went", async () => {
    await signedIn("phil@example.com");
    const [member] = listMembers(getDb());
    await members({ moved: "2", to: String(member.id) });
    expect(screen.getByRole("status")).toHaveTextContent("2 devices now belong to phil@example.com. Nothing needs pairing again.");
  });
});
