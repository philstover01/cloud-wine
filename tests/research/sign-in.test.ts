// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as readProgress } from "@/app/api/research/route";
import { GET as readResearch } from "@/app/api/wines/[id]/research/route";
import { addLocalMember, createPairingCode, pairWithCode } from "@/lib/auth/members";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { aiFetch } from "@/lib/ai/http";
import { closeDb, createMember, createWine, getDb } from "@/lib/db";
import { queueResearch, stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
import { researchReport } from "@/lib/research/report";

vi.mock("@/lib/ai/http", async (original) => ({ ...(await original<typeof import("@/lib/ai/http")>()), aiFetch: vi.fn() }));

// With Sign in with ChatGPT, research asked for by a member who has not signed
// in cannot run. Their phone is told that it is their sign-in that is missing.
let dataDir: string;
const previous = { dataDir: process.env.DATA_DIR, provider: process.env.AI_PROVIDER, pace: process.env.RESEARCH_PACE_SECONDS };
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

beforeEach(() => {
  closeDb();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-research-sign-in-"));
  process.env.DATA_DIR = dataDir;
  process.env.AI_PROVIDER = "chatgpt";
  process.env.RESEARCH_PACE_SECONDS = "0";
  // Nothing here may reach the network.
  vi.mocked(aiFetch).mockRejectedValue(new Error("No network in tests"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(async () => {
  await whenResearchIdle();
  stopResearchQueue();
  closeDb();
  vi.restoreAllMocks();
  restore("DATA_DIR", previous.dataDir);
  restore("AI_PROVIDER", previous.provider);
  restore("RESEARCH_PACE_SECONDS", previous.pace);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const cookieFor = (memberId: number) =>
  `${SESSION_COOKIE}=${pairWithCode(getDb(), createPairingCode(getDb(), memberId).code, "iPhone")!.token}`;
const from = (cookie: string, address: string) => new Request(`https://mini.example-tailnet.ts.net${address}`, { headers: { cookie } });
const report = async (cookie: string, wineId: number) =>
  (await readResearch(from(cookie, `/api/wines/${wineId}/research`), { params: Promise.resolve({ id: String(wineId) }) })).json();

describe("research for a member who has not signed in with ChatGPT", () => {
  it("waits, and tells that member it is off for them; a signed-in member gets the general words", async () => {
    // Sam was added by hand while the provider was the stub. Rosa has signed in.
    const sam = addLocalMember(getDb(), "Sam", { env: {} });
    const rosa = createMember(getDb(), { name: "rosa@example.com", accountId: "a".repeat(32) });
    const samCookie = cookieFor(sam.id);
    const rosaCookie = cookieFor(rosa.id);
    const wine = createWine(getDb(), { producer: "Hollow Oak", name: "Estate Red", vintage: 2020 });

    queueResearch(getDb(), [wine.id], { createdBy: String(sam.id) });
    await whenResearchIdle();

    expect(await report(samCookie, wine.id)).toMatchObject({ state: "paused", paused: "sign_in", signIn: true, research: null });
    const forRosa = await report(rosaCookie, wine.id);
    expect(forRosa).toMatchObject({ state: "paused", paused: "sign_in" });
    expect(forRosa).not.toHaveProperty("signIn");

    expect(await (await readProgress(from(samCookie, "/api/research"))).json()).toMatchObject({
      waiting: 1,
      paused: { reason: "sign_in" },
      signIn: true,
    });
    expect(await (await readProgress(from(rosaCookie, "/api/research"))).json()).not.toHaveProperty("signIn");
    expect(aiFetch).not.toHaveBeenCalled();
  });

  it("says nothing of the kind with a provider that needs no sign-in, or with nobody asking", () => {
    const wine = createWine(getDb(), { producer: "Hollow Oak", name: "Estate Red", vintage: 2020 });
    const sam = { name: "Sam", accountId: null };
    expect(researchReport(getDb(), wine.id, new Date(), sam).signIn).toBe(true);
    expect(researchReport(getDb(), wine.id)).not.toHaveProperty("signIn");
    for (const provider of ["stub", "openai", ""]) {
      process.env.AI_PROVIDER = provider;
      expect(researchReport(getDb(), wine.id, new Date(), sam)).not.toHaveProperty("signIn");
    }
  });
});
