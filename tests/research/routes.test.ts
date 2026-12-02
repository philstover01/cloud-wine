// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiConfigurationError, type AiProvider } from "@/lib/ai";
import { STUB_FIXTURES, createStubProvider } from "@/lib/ai/stub";
import { addResearch, closeDb, getDb, listResearch, listWines } from "@/lib/db";
import { whenResearchIdle } from "@/lib/research/queue";
import { drinkStatus } from "@/lib/research/status";
import { jpegBytes } from "../photos/fixtures";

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

import { POST as saveBatch } from "@/app/api/bottles/batch/route";
import { POST as saveBottle } from "@/app/api/bottles/route";
import { POST as uploadPhoto } from "@/app/api/photos/route";
import { GET as readResearch } from "@/app/api/wines/[id]/research/route";
import { PATCH as editWine } from "@/app/api/wines/[id]/route";
import { POST as addByHand } from "@/app/api/wines/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-research-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
  ai.provider = null;
});
afterEach(async () => {
  await whenResearchIdle();
  closeDb();
  vi.restoreAllMocks();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const json = (url: string, body: unknown, method = "POST") =>
  new Request(`http://cellar.test${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

let photoSeed = 300;
async function upload(): Promise<string> {
  const body = new FormData();
  body.append("photo", new Blob([jpegBytes(photoSeed++)], { type: "image/jpeg" }), "label.jpg");
  const response = await uploadPhoto(new Request("http://cellar.test/api/photos", { method: "POST", body }));
  return (await response.json()).id;
}

const fixture = (id: string) => STUB_FIXTURES.find((f) => f.id === id)!;
const getResearch = (wineId: number | string) =>
  readResearch(new Request(`http://cellar.test/api/wines/${wineId}/research`), {
    params: Promise.resolve({ id: String(wineId) }),
  });

describe("saving a new wine queues its research", () => {
  it("a confirmed label: the save answers first, then the research is there", async () => {
    const { label, research } = fixture("vennaro-barolo-2016");
    const saved = await saveBottle(json("/api/bottles", { photoId: await upload(), wine: label }));
    expect(saved.status).toBe(201);
    const { wineId } = await saved.json();

    await whenResearchIdle();

    const stored = listResearch(getDb(), wineId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      readyFrom: research.readyFrom,
      peak: research.peak,
      drinkBy: research.drinkBy,
      rung: research.rung,
      confidence: research.confidence,
      reason: research.reason,
      sources: research.sources,
      createdBy: "test-account",
    });
  });

  it("a second bottle of a wine already on the list is not researched again", async () => {
    const { label } = fixture("vennaro-barolo-2016");
    const first = await (await saveBottle(json("/api/bottles", { photoId: await upload(), wine: label }))).json();
    await whenResearchIdle();
    const second = await (await saveBottle(json("/api/bottles", { photoId: await upload(), wine: label }))).json();
    await whenResearchIdle();

    expect(second).toMatchObject({ wineId: first.wineId, matched: true });
    expect(listResearch(getDb(), first.wineId)).toHaveLength(1);
  });

  it("saving the same photo twice researches the wine once", async () => {
    const { label } = fixture("vennaro-barolo-2016");
    const photoId = await upload();
    const first = await (await saveBottle(json("/api/bottles", { photoId, wine: label }))).json();
    await saveBottle(json("/api/bottles", { photoId, wine: label }));
    await whenResearchIdle();

    expect(listResearch(getDb(), first.wineId)).toHaveLength(1);
  });

  it("a batch: each new wine once, however many bottles of it", async () => {
    const ids = ["marvao-douro-2020", "tidewater-pinot-2021", "marvao-douro-2020", "casa-lumera-rose-2024"];
    const bottles = [];
    for (const id of ids) bottles.push({ photoId: await upload(), wine: fixture(id).label });

    const saved = await saveBatch(json("/api/bottles/batch", { bottles }));
    expect(saved.status).toBe(201);
    await whenResearchIdle();

    const wines = listWines(getDb());
    expect(wines).toHaveLength(3);
    for (const wine of wines) {
      const stored = listResearch(getDb(), wine.id);
      expect(stored, wine.producer).toHaveLength(1);
      expect(stored[0].createdBy).toBe("test-account");
    }
  });

  it("a wine typed in by hand, with several bottles, is researched once", async () => {
    const { label, research } = fixture("lindenhof-riesling-2021");
    const saved = await addByHand(json("/api/wines", { wine: label, quantity: 3 }));
    expect(saved.status).toBe(201);
    const { wineId } = await saved.json();
    await whenResearchIdle();

    const stored = listResearch(getDb(), wineId);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ rung: research.rung, drinkBy: research.drinkBy, createdBy: "test-account" });
  });

  it("a wine the provider has never heard of still gets a window, on the lowest rung", async () => {
    const wine = { ...fixture("lindenhof-riesling-2021").label, producer: "Weingut Nirgendwo", name: "Trocken" };
    const { wineId } = await (await addByHand(json("/api/wines", { wine }))).json();
    await whenResearchIdle();

    expect(listResearch(getDb(), wineId)[0]).toMatchObject({ rung: 4, confidence: "low" });
  });

  it("the save succeeds even when research cannot run, and the wine stays unresearched", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    ai.provider = {
      ...createStubProvider(),
      researchWine: async () => {
        throw new AiConfigurationError("Research is not set up.");
      },
    };

    const saved = await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }));
    expect(saved.status).toBe(201);
    const { wineId } = await saved.json();
    await whenResearchIdle();

    expect(listResearch(getDb(), wineId)).toHaveLength(0);
    expect(logged).toHaveBeenCalledWith(`Research failed for wine ${wineId}:`, "Research is not set up.");
    const body = await (await getResearch(wineId)).json();
    expect(body).toEqual({ status: null, researching: false, research: null });
  });

  it("nothing is researched when the save is refused", async () => {
    const asked = vi.fn();
    ai.provider = { ...createStubProvider(), researchWine: asked };

    session.signedIn = false;
    expect((await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).status).toBe(401);
    session.signedIn = true;
    expect((await addByHand(json("/api/wines", { wine: { producer: "", name: "" } }))).status).toBe(422);
    await whenResearchIdle();

    expect(asked).not.toHaveBeenCalled();
  });

  it("editing a wine does not queue research", async () => {
    const { label } = fixture("penalara-rioja-2017");
    const { wineId } = await (await addByHand(json("/api/wines", { wine: label }))).json();
    await whenResearchIdle();

    const edited = await editWine(json(`/api/wines/${wineId}`, { wine: { ...label, vintage: 2018 } }, "PATCH"), {
      params: Promise.resolve({ id: String(wineId) }),
    });
    expect(edited.status).toBe(200);
    await whenResearchIdle();

    expect(listResearch(getDb(), wineId)).toHaveLength(1);
  });
});

describe("GET /api/wines/:id/research", () => {
  it("says research is under way straight after the save, then returns it with today's status", async () => {
    const { label, research } = fixture("trois-merles-gevrey-2019");
    // A provider that answers only when the test lets it.
    const stub = createStubProvider();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    ai.provider = { ...stub, researchWine: async (wine) => (await held, stub.researchWine(wine)) };
    const { wineId } = await (await addByHand(json("/api/wines", { wine: label }))).json();

    const early = await getResearch(wineId);
    expect(early.status).toBe(200);
    expect(await early.json()).toEqual({ status: null, researching: true, research: null });

    answer();
    await whenResearchIdle();
    const body = await (await getResearch(wineId)).json();
    expect(body).toMatchObject({
      status: drinkStatus(research, new Date()),
      researching: false,
      research: {
        readyFrom: research.readyFrom,
        peak: research.peak,
        drinkBy: research.drinkBy,
        rung: research.rung,
        confidence: research.confidence,
        reason: research.reason,
        sources: research.sources,
        overridden: false,
      },
    });
    expect(body.status).not.toBeNull();
    // Who ran it stays on the server.
    expect(body.research).not.toHaveProperty("createdBy");
  });

  it("returns the latest research", async () => {
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    await whenResearchIdle();
    const later = addResearch(getDb(), { wineId, rung: 2, confidence: "medium", reason: "A later look.", drinkBy: 2041 });

    const body = await (await getResearch(wineId)).json();
    expect(body.research).toMatchObject({ id: later.id, reason: "A later look.", drinkBy: 2041 });
  });

  it("refuses when nobody is signed in", async () => {
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    session.signedIn = false;
    expect((await getResearch(wineId)).status).toBe(401);
  });

  it.each(["999", "0", "abc", "1.5", "-1"])("404 for a wine that is not on the list (%s)", async (id) => {
    expect((await getResearch(id)).status).toBe(404);
  });
});
