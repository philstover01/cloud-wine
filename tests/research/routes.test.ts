// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiConfigurationError, type AiProvider } from "@/lib/ai";
import { STUB_FIXTURES, createStubProvider } from "@/lib/ai/stub";
import { addResearch, closeDb, getDb, listResearch, listResearchOverrides, listWines } from "@/lib/db";
import { stopResearchQueue, whenResearchIdle } from "@/lib/research/queue";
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
import { GET as readProgress, POST as researchCellar } from "@/app/api/research/route";
import { POST as resumeResearch } from "@/app/api/research/resume/route";
import { DELETE as clearDates, PUT as setDates } from "@/app/api/wines/[id]/research/override/route";
import { GET as readResearch, POST as researchAgain } from "@/app/api/wines/[id]/research/route";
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
  stopResearchQueue();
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

/** The report for a wine with no research and no dates of its own, bar `researching`. */
const NOTHING_YET = {
  status: null,
  research: null,
  history: [],
  window: { readyFrom: null, peak: null, drinkBy: null },
  own: { readyFrom: false, peak: false, drinkBy: false },
};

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
    // The provider is not set up: the queue pauses, and the wine waits on it.
    expect(body).toEqual({ ...NOTHING_YET, researching: false, state: "paused", paused: "setup" });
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
    expect(await early.json()).toEqual({ ...NOTHING_YET, researching: true, state: "running", paused: null });

    answer();
    await whenResearchIdle();
    const body = await (await getResearch(wineId)).json();
    expect(body).toMatchObject({
      status: drinkStatus(research, new Date()),
      researching: false,
      state: "done",
      paused: null,
      research: {
        readyFrom: research.readyFrom,
        peak: research.peak,
        drinkBy: research.drinkBy,
        rung: research.rung,
        confidence: research.confidence,
        reason: research.reason,
        sources: research.sources,
      },
      window: { readyFrom: research.readyFrom, peak: research.peak, drinkBy: research.drinkBy },
      own: { readyFrom: false, peak: false, drinkBy: false },
    });
    expect(body.history).toEqual([body.research]);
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

describe("POST /api/wines/:id/research (research again)", () => {
  const again = (wineId: number | string) =>
    researchAgain(new Request(`http://cellar.test/api/wines/${wineId}/research`, { method: "POST" }), {
      params: Promise.resolve({ id: String(wineId) }),
    });

  it("answers at once, then adds a new result and keeps the old one", async () => {
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    await whenResearchIdle();
    const stub = createStubProvider();
    ai.provider = { ...stub, researchWine: async (wine) => ({ ...(await stub.researchWine(wine)), drinkBy: 2044, reason: "A fresh look." }) };

    const response = await again(wineId);
    expect(response.status).toBe(202);
    const early = await response.json();
    expect(early.researching).toBe(true);
    expect(early.history).toHaveLength(1);

    await whenResearchIdle();
    const body = await (await getResearch(wineId)).json();
    expect(body.researching).toBe(false);
    expect(body.history).toHaveLength(2);
    expect(body.research).toMatchObject({ reason: "A fresh look.", drinkBy: 2044 });
    expect(body.history[1]).toEqual(early.research);
    expect(listResearch(getDb(), wineId)[0].createdBy).toBe("test-account");
  });

  it("researches a wine whose first research never arrived", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    ai.provider = {
      ...createStubProvider(),
      researchWine: async () => {
        throw new AiConfigurationError("Research is not set up.");
      },
    };
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    await whenResearchIdle();
    ai.provider = null;

    expect((await again(wineId)).status).toBe(202);
    await whenResearchIdle();

    expect(listResearch(getDb(), wineId)).toHaveLength(1);
  });

  it("refuses when nobody is signed in, and 404s for a wine that is not on the list", async () => {
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    await whenResearchIdle();
    expect((await again(999)).status).toBe(404);
    expect((await again("abc")).status).toBe(404);
    session.signedIn = false;
    expect((await again(wineId)).status).toBe(401);
    await whenResearchIdle();
    expect(listResearch(getDb(), wineId)).toHaveLength(1);
  });
});

describe("/api/wines/:id/research/override (dates set by hand)", () => {
  const context = (wineId: number | string) => ({ params: Promise.resolve({ id: String(wineId) }) });
  const put = (wineId: number | string, body: unknown) =>
    setDates(json(`/api/wines/${wineId}/research/override`, body, "PUT"), context(wineId));
  const clear = (wineId: number | string) =>
    clearDates(new Request(`http://cellar.test/api/wines/${wineId}/research/override`, { method: "DELETE" }), context(wineId));
  // A wine with research from the stub.
  const rioja = async (): Promise<number> => {
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    await whenResearchIdle();
    return wineId;
  };

  it("sets a date as the person's own and answers with the window now in force", async () => {
    const wineId = await rioja();
    const researched = fixture("penalara-rioja-2017").research;

    const response = await put(wineId, { drinkBy: researched.drinkBy! + 6 });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      window: { readyFrom: researched.readyFrom, peak: researched.peak, drinkBy: researched.drinkBy! + 6 },
      own: { readyFrom: false, peak: false, drinkBy: true },
      research: { drinkBy: researched.drinkBy },
    });
    expect(body.status).toBe(drinkStatus(body.window, new Date()));
    expect(await (await getResearch(wineId)).json()).toEqual(body);
    expect(listResearchOverrides(getDb(), wineId)[0].createdBy).toBe("test-account");
  });

  it("the person's date stays through a re-run, until it is cleared", async () => {
    const wineId = await rioja();
    const researched = fixture("penalara-rioja-2017").research;
    await put(wineId, { drinkBy: 2045, readyFrom: 2021 });

    await researchAgain(new Request(`http://cellar.test/api/wines/${wineId}/research`, { method: "POST" }), context(wineId));
    await whenResearchIdle();
    let body = await (await getResearch(wineId)).json();
    expect(body.history).toHaveLength(2);
    expect(body).toMatchObject({ window: { readyFrom: 2021, drinkBy: 2045 }, own: { readyFrom: true, drinkBy: true } });

    body = await (await put(wineId, { drinkBy: null })).json();
    expect(body).toMatchObject({
      window: { readyFrom: 2021, drinkBy: researched.drinkBy },
      own: { readyFrom: true, peak: false, drinkBy: false },
    });

    const cleared = await clear(wineId);
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({
      window: { readyFrom: researched.readyFrom, peak: researched.peak, drinkBy: researched.drinkBy },
      own: { readyFrom: false, peak: false, drinkBy: false },
    });
    // Clearing again is not an error.
    expect((await clear(wineId)).status).toBe(200);
  });

  it("names the date that is wrong and stores nothing", async () => {
    const wineId = await rioja();
    const { readyFrom } = fixture("penalara-rioja-2017").research;

    const notAYear = await put(wineId, { drinkBy: "soon", peak: 1500 });
    expect(notAYear.status).toBe(422);
    expect(await notAYear.json()).toEqual({
      error: "Some dates need another look.",
      fields: { drinkBy: "Give a year, like 2031.", peak: "The year should be between 1800 and 2200." },
    });

    const wrongSide = await put(wineId, { drinkBy: readyFrom! - 1 });
    expect(wrongSide.status).toBe(422);
    expect(await wrongSide.json()).toEqual({
      error: "Some dates need another look.",
      fields: { drinkBy: `That is before the ready-from year, ${readyFrom}.` },
    });

    expect(listResearchOverrides(getDb(), wineId)).toHaveLength(0);
  });

  it("refuses a body that names no date, or is not JSON", async () => {
    const wineId = await rioja();
    expect((await put(wineId, {})).status).toBe(400);
    expect((await put(wineId, { vintage: 2020 })).status).toBe(400);
    expect((await put(wineId, [2040])).status).toBe(400);
    const notJson = new Request(`http://cellar.test/api/wines/${wineId}/research/override`, { method: "PUT", body: "2040" });
    expect((await setDates(notJson, context(wineId))).status).toBe(400);
  });

  it("refuses when nobody is signed in, and 404s for a wine that is not on the list", async () => {
    const wineId = await rioja();
    expect((await put(999, { drinkBy: 2040 })).status).toBe(404);
    expect((await clear("abc")).status).toBe(404);
    session.signedIn = false;
    expect((await put(wineId, { drinkBy: 2040 })).status).toBe(401);
    expect((await clear(wineId)).status).toBe(401);
    expect(listResearchOverrides(getDb(), wineId)).toHaveLength(0);
  });
});

describe("POST /api/research (research the whole cellar again)", () => {
  const all = () => researchCellar(new Request("http://cellar.test/api/research", { method: "POST" }));

  it("queues every wine in the cellar and says how many", async () => {
    for (const id of ["penalara-rioja-2017", "lindenhof-riesling-2021", "marvao-douro-2020"]) {
      await addByHand(json("/api/wines", { wine: fixture(id).label }));
    }
    await whenResearchIdle();

    const response = await all();
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ queued: 3 });
    await whenResearchIdle();

    for (const wine of listWines(getDb())) expect(listResearch(getDb(), wine.id), wine.producer).toHaveLength(2);
  });

  it("refuses when nobody is signed in", async () => {
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    await whenResearchIdle();
    session.signedIn = false;
    expect((await all()).status).toBe(401);
    await whenResearchIdle();
    expect(listResearch(getDb(), wineId)).toHaveLength(1);
  });
});

describe("GET /api/research (how far the queue has got) and POST /api/research/resume", () => {
  const progress = () => readProgress(new Request("http://cellar.test/api/research"));
  const resume = () => resumeResearch(new Request("http://cellar.test/api/research/resume", { method: "POST" }));

  it("counts nothing before any research is queued", async () => {
    expect(await (await progress()).json()).toEqual({ total: 0, researched: 0, failed: 0, waiting: 0, paused: null });
  });

  it("counts the wines of a round as they are researched", async () => {
    for (const id of ["penalara-rioja-2017", "lindenhof-riesling-2021", "marvao-douro-2020"]) {
      await addByHand(json("/api/wines", { wine: fixture(id).label }));
    }
    await whenResearchIdle();
    await researchCellar(new Request("http://cellar.test/api/research", { method: "POST" }));

    expect(await (await progress()).json()).toEqual({ total: 3, researched: 0, failed: 0, waiting: 3, paused: null });
    await whenResearchIdle();
    expect(await (await progress()).json()).toEqual({ total: 3, researched: 3, failed: 0, waiting: 0, paused: null });
  });

  it("says why the queue is paused, and resuming carries on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    ai.provider = {
      ...createStubProvider(),
      researchWine: async () => {
        throw new AiConfigurationError("Research is not set up.");
      },
    };
    const { wineId } = await (await addByHand(json("/api/wines", { wine: fixture("penalara-rioja-2017").label }))).json();
    await whenResearchIdle();

    const paused = await (await progress()).json();
    expect(paused).toMatchObject({ total: 1, researched: 0, waiting: 1, paused: { reason: "setup" } });
    expect(typeof paused.paused.until).toBe("string");

    ai.provider = null;
    const response = await resume();
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ waiting: 1, paused: null });
    await whenResearchIdle();

    expect(listResearch(getDb(), wineId)).toHaveLength(1);
    expect(await (await progress()).json()).toEqual({ total: 1, researched: 1, failed: 0, waiting: 0, paused: null });
  });

  it("refuses when nobody is signed in", async () => {
    session.signedIn = false;
    expect((await progress()).status).toBe(401);
    expect((await resume()).status).toBe(401);
  });
});
