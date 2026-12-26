// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AiConfigurationError,
  AiNotPermittedError,
  AiPhotoError,
  AiRateLimitError,
  AiResponseError,
  AiSignInRequiredError,
  AiTimeoutError,
  AiUnavailableError,
  AiUsageLimitError,
  type AiProvider,
} from "@/lib/ai";
import { createStubProvider } from "@/lib/ai/stub";
import { readFailLogLine } from "@/lib/labels/failure";
import { whenResearchIdle } from "@/lib/research/queue";
import { closeDb, getDb, listBottles, listPhotos, listWines } from "@/lib/db";
import { jpegBytes } from "../photos/fixtures";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

// The stub provider unless a test swaps in one that fails.
const ai = vi.hoisted(() => ({ provider: null as AiProvider | null }));
vi.mock("@/lib/ai", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ai")>();
  return { ...original, getAiProvider: () => ai.provider ?? original.getAiProvider({}) };
});

import { POST as saveBottle } from "@/app/api/bottles/route";
import { POST as readLabel } from "@/app/api/labels/read/route";
import { POST as uploadPhoto } from "@/app/api/photos/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-capture-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
  ai.provider = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  // Saving a new wine queues research in the background; let it finish first.
  await whenResearchIdle();
  closeDb();
  vi.restoreAllMocks();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const json = (url: string, body: unknown) =>
  new Request(`http://cellar.test${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

async function upload(bytes = jpegBytes(300)): Promise<string> {
  const body = new FormData();
  body.append("photo", new Blob([bytes], { type: "image/jpeg" }), "label.jpg");
  const response = await uploadPhoto(new Request("http://cellar.test/api/photos", { method: "POST", body }));
  return (await response.json()).id;
}

const MISSING_PHOTO = "2026/00000000-0000-4000-8000-000000000000.jpg";

describe("the confirm flow on the stub provider", () => {
  it("photo, label read, confirm: a new wine with one bottle and its photo", async () => {
    const photoId = await upload();

    const read = await readLabel(json("/api/labels/read", { photoId }));
    expect(read.status).toBe(200);
    const { details } = await read.json();
    // Whatever the stub read for these bytes, it reads the same thing every time.
    expect(details).toEqual(await createStubProvider().readLabel({ data: jpegBytes(300), mediaType: "image/jpeg" }));
    // Reading saves nothing.
    expect(listWines(getDb())).toHaveLength(0);

    const saved = await saveBottle(json("/api/bottles", { photoId, wine: details }));
    expect(saved.status).toBe(201);
    const result = await saved.json();
    expect(result).toMatchObject({ matched: false, bottlesInCellar: 1 });

    const wines = listWines(getDb());
    expect(wines).toHaveLength(1);
    expect(wines[0]).toMatchObject({ id: result.wineId, producer: details.producer, vintage: details.vintage });
    const bottles = listBottles(getDb());
    expect(bottles.map((b) => b.id)).toEqual([result.bottleId]);
    expect(listPhotos(getDb(), result.bottleId).map((p) => p.path)).toEqual([`photos/${photoId}`]);
  });

  it("saves what the person corrected, not what was read", async () => {
    const photoId = await upload();
    const { details } = await (await readLabel(json("/api/labels/read", { photoId }))).json();

    const corrected = { ...details, vintage: null, producer: "Tenuta Collefiore" };
    const saved = await saveBottle(json("/api/bottles", { photoId, wine: corrected }));
    expect(saved.status).toBe(201);
    expect(listWines(getDb())[0]).toMatchObject({ producer: "Tenuta Collefiore", vintage: null });
  });

  it("the same wine photographed again becomes a second bottle of one wine", async () => {
    const first = await upload();
    const second = await upload();
    expect(second).not.toBe(first);

    for (const photoId of [first, second]) {
      const { details } = await (await readLabel(json("/api/labels/read", { photoId }))).json();
      await saveBottle(json("/api/bottles", { photoId, wine: details }));
    }

    expect(listWines(getDb())).toHaveLength(1);
    expect(listBottles(getDb())).toHaveLength(2);
  });

  it("answers a repeated save of one photo without adding another bottle", async () => {
    const photoId = await upload();
    const { details } = await (await readLabel(json("/api/labels/read", { photoId }))).json();
    const first = await saveBottle(json("/api/bottles", { photoId, wine: details }));
    const again = await saveBottle(json("/api/bottles", { photoId, wine: details }));

    expect(again.status).toBe(200);
    expect((await again.json()).bottleId).toBe((await first.json()).bottleId);
    expect(listBottles(getDb())).toHaveLength(1);
  });
});

describe("POST /api/labels/read", () => {
  it("is for signed-in people only", async () => {
    const photoId = await upload();
    session.signedIn = false;
    expect((await readLabel(json("/api/labels/read", { photoId }))).status).toBe(401);
  });

  it("refuses a photo id it did not issue, and a body that is not JSON", async () => {
    expect((await readLabel(json("/api/labels/read", { photoId: "../../etc/passwd" }))).status).toBe(400);
    expect((await readLabel(json("/api/labels/read", {}))).status).toBe(400);
    expect((await readLabel(json("/api/labels/read", "not json"))).status).toBe(400);
  });

  it("says when the photo is gone", async () => {
    const response = await readLabel(json("/api/labels/read", { photoId: MISSING_PHOTO }));
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ reason: "photo" });
  });

  it.each([
    ["sign_in", new AiSignInRequiredError("Not signed in."), 403, /sign in with ChatGPT/],
    ["usage_limit", new AiUsageLimitError("The plan is spent."), 429, /usage limit.*Try again later\./],
    ["timeout", new AiTimeoutError("Slow answer."), 504, /took too long/],
    ["photo", new AiPhotoError("Bad image."), 422, /could not be opened/],
    ["label", new AiResponseError("Not JSON."), 422, /could not be made out/],
    ["busy", new AiRateLimitError("Slow down.", 30), 429, /busy/],
    ["unavailable", new AiUnavailableError("Bad gateway."), 502, /not answering/],
    ["unavailable", new Error("socket hang up"), 502, /not answering/],
    ["not_set_up", new AiConfigurationError("OPENAI_API_KEY is not set."), 503, /not set up/],
    ["not_allowed", new AiNotPermittedError("Not eligible."), 403, /cannot be used/],
  ])("answers a failed read with the reason %s and plain words", async (reason, failure, status, line) => {
    ai.provider = {
      ...createStubProvider(),
      readLabel: async () => {
        throw failure;
      },
    };
    const response = await readLabel(json("/api/labels/read", { photoId: await upload() }));
    expect(response.status).toBe(status);
    const answer = await response.json();
    expect(answer.reason).toBe(reason);
    expect(answer.error).toMatch(line);
    // Never a guess at when, and never the provider's own message.
    expect(answer.error).not.toMatch(/\d+ (second|minute|hour)/);
    expect(answer.error).not.toContain(failure.message);
  });

  it("a read with neither a producer nor a name is a label that could not be made out", async () => {
    const stub = createStubProvider();
    ai.provider = { ...stub, readLabel: async (image) => ({ ...(await stub.readLabel(image)), producer: " ", name: "" }) };
    const response = await readLabel(json("/api/labels/read", { photoId: await upload() }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ reason: "label" });
  });

  it("logs the reason, the provider's code and the request id, and never a token", async () => {
    const token = "eyJhbGciOi.secret-access-token.sig";
    ai.provider = {
      ...createStubProvider(),
      readLabel: async () => {
        throw new AiUsageLimitError(`Refused for Bearer ${token}`, {
          code: "subscription_sharing_usage_limit_exceeded",
          requestId: "req_abc123",
        });
      },
    };
    await readLabel(json("/api/labels/read", { photoId: await upload() }));
    const logged = vi.mocked(console.error).mock.calls.map((call) => call.map(String).join(" "));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("reason usage_limit");
    expect(logged[0]).toContain("code subscription_sharing_usage_limit_exceeded");
    expect(logged[0]).toContain("request req_abc123");
    expect(logged[0]).not.toContain("secret");
    expect(logged[0]).not.toContain("Bearer");
  });

  it("does not log a code or a request id that is not one plain word, or looks like a key", () => {
    const line = readFailLogLine("unavailable", new AiUnavailableError("x", { code: "eyJhbGciOi.a.b", requestId: "Bearer abc" }));
    expect(line).toContain("code none, request none");
    expect(readFailLogLine("timeout", new AiTimeoutError("x"))).toContain("reason timeout, code timeout");
  });
});

describe("POST /api/bottles", () => {
  const wine = { producer: "Castello Vennaro", name: "Rocche Alte", vintage: 2016 };

  it("is for signed-in people only", async () => {
    const photoId = await upload();
    session.signedIn = false;
    expect((await saveBottle(json("/api/bottles", { photoId, wine }))).status).toBe(401);
    session.signedIn = true;
    expect(listWines(getDb())).toHaveLength(0);
  });

  it("refuses a missing or foreign photo id and a body that is not JSON", async () => {
    expect((await saveBottle(json("/api/bottles", { wine }))).status).toBe(400);
    expect((await saveBottle(json("/api/bottles", { photoId: "2026/x.jpg", wine }))).status).toBe(400);
    expect((await saveBottle(json("/api/bottles", "not json"))).status).toBe(400);
    expect((await saveBottle(json("/api/bottles", { photoId: MISSING_PHOTO, wine }))).status).toBe(404);
  });

  it("names the fields that need another look and saves nothing", async () => {
    const photoId = await upload();
    const response = await saveBottle(json("/api/bottles", { photoId, wine: { ...wine, producer: "", vintage: 1492 } }));
    expect(response.status).toBe(422);
    const result = await response.json();
    expect(Object.keys(result.fields).sort()).toEqual(["producer", "vintage"]);
    expect(listWines(getDb())).toHaveLength(0);
    expect(listBottles(getDb())).toHaveLength(0);
  });
});
