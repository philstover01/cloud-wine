// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiMember } from "@/lib/ai";

// The queue asks for a provider for each wine; here we note who it asked on behalf of, and answer from the stub.
const asked = vi.hoisted(() => ({ members: [] as Array<AiMember | undefined> }));
vi.mock("@/lib/ai", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ai")>();
  return {
    ...original,
    getAiProvider: (_env: unknown, member?: AiMember) => {
      asked.members.push(member);
      return original.getAiProvider({});
    },
  };
});

import { createMember, createWine, listResearch } from "@/lib/db";
import { queueResearch, stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
import { type TempDatabase, openTempDatabase } from "../db/helpers";

const previousPace = process.env.RESEARCH_PACE_SECONDS;
let temp: TempDatabase;

beforeEach(() => {
  asked.members = [];
  process.env.RESEARCH_PACE_SECONDS = "0";
  temp = openTempDatabase();
});
afterEach(async () => {
  await whenResearchIdle();
  stopResearchQueue();
  temp.cleanup();
  process.env.RESEARCH_PACE_SECONDS = previousPace;
});

const wine = (name: string) => createWine(temp.db, { producer: "Hollow Oak", name, vintage: 2020 }).id;

describe("background research", () => {
  it("runs as the member who queued it", async () => {
    const rosa = createMember(temp.db, { name: "rosa@example.com", accountId: "a".repeat(32) });
    const sam = createMember(temp.db, { name: "Sam" });
    const first = wine("Estate Red");
    const second = wine("Hillside White");

    queueResearch(temp.db, [first], { createdBy: String(rosa.id) });
    await whenResearchIdle();
    queueResearch(temp.db, [second], { createdBy: String(sam.id) });
    await whenResearchIdle();

    expect(asked.members).toEqual([
      { name: "rosa@example.com", accountId: "a".repeat(32) },
      { name: "Sam", accountId: null },
    ]);
    expect(listResearch(temp.db, first)[0].createdBy).toBe(String(rosa.id));
    expect(listResearch(temp.db, second)[0].createdBy).toBe(String(sam.id));
  });

  it("names nobody when the job does not say who queued it, so no plan can be borrowed", async () => {
    createMember(temp.db, { name: "rosa@example.com", accountId: "a".repeat(32) });
    queueResearch(temp.db, [wine("Estate Red")], { createdBy: "local" });
    await whenResearchIdle();
    queueResearch(temp.db, [wine("Hillside White")]);
    await whenResearchIdle();
    queueResearch(temp.db, [wine("Old Vine")], { createdBy: "999" });
    await whenResearchIdle();
    expect(asked.members).toEqual([undefined, undefined, undefined]);
  });
});
