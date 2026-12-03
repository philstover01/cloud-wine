// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayKey } from "@/lib/cellar/consumed-details";
import { addBottle, closeDb, createWine, getBottle, getDb, listBottles, listEvents } from "@/lib/db";

// Sign-in arrives in CW-07; here it is a switch the tests flip.
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getSignedInAccount: async () => (session.signedIn ? { id: "test-account" } : null),
}));

import { PATCH as patchBottle } from "@/app/api/bottles/[id]/route";
import { DELETE as deleteRoute, GET as getRoute, PUT as putRoute } from "@/app/api/events/[id]/route";
import { GET as listRoute, POST as postRoute } from "@/app/api/events/route";

let dataDir: string;
const previousDataDir = process.env.DATA_DIR;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-events-"));
  process.env.DATA_DIR = dataDir;
  session.signedIn = true;
});
afterEach(() => {
  closeDb();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const params = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const request = (method: string, url: string, body?: unknown) =>
  new Request(`http://cellar.test${url}`, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const post = (body: unknown) => postRoute(request("POST", "/api/events", body));
const list = () => listRoute(request("GET", "/api/events"));
const get = (id: string | number) => getRoute(request("GET", `/api/events/${id}`), params(id));
const put = (id: string | number, body: unknown) => putRoute(request("PUT", `/api/events/${id}`, body), params(id));
const remove = (id: string | number) => deleteRoute(request("DELETE", `/api/events/${id}`), params(id));

/** An original sample wine with three bottles, one of them drunk; not a real producer. */
function cellar() {
  const db = getDb();
  const wine = createWine(db, { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021 });
  const drunk = addBottle(db, { wineId: wine.id, addedAt: "2026-10-01T12:00:00.000Z", status: "consumed", consumedAt: "2026-11-20T20:00:00.000Z", rating: 4 });
  const first = addBottle(db, { wineId: wine.id, addedAt: "2026-11-01T12:00:00.000Z" });
  const second = addBottle(db, { wineId: wine.id, addedAt: "2026-11-02T12:00:00.000Z" });
  return { wineId: wine.id, drunk: drunk.id, first: first.id, second: second.id };
}
const inCellar = (wineId: number) => listBottles(getDb(), { wineId, status: "in_cellar" }).length;
const DINNER = { name: "Sunday dinner", date: "2026-11-29" };

describe("POST /api/events", () => {
  it("saves an event with its day and the bottles opened", async () => {
    const { wineId, drunk, first } = cellar();
    const response = await post({ ...DINNER, note: "Six of us.", bottleIds: [drunk], open: [{ wineId, bottles: 1 }] });

    expect(response.status).toBe(201);
    const { event } = await response.json();
    expect(event).toEqual({
      id: expect.any(Number),
      name: "Sunday dinner",
      date: "2026-11-29",
      day: "November 29, 2026",
      note: "Six of us.",
      bottles: [
        { bottleId: drunk, wineId, wine: "Hollow Oak Cellars Estate Syrah 2021", drunkDay: "November 20, 2026", rating: 4 },
        { bottleId: first, wineId, wine: "Hollow Oak Cellars Estate Syrah 2021", drunkDay: "November 29, 2026", rating: null },
      ],
    });
    expect(getBottle(getDb(), first)).toMatchObject({ status: "consumed" });
    expect(inCellar(wineId)).toBe(1);
  });

  it("saves an event with no bottles", async () => {
    const response = await post(DINNER);
    expect(response.status).toBe(201);
    expect((await response.json()).event).toMatchObject({ name: "Sunday dinner", bottles: [] });
  });

  it("names what needs another look and saves nothing", async () => {
    const response = await post({ name: " ", date: "tomorrow", bottleIds: ["x"] });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "Some details need another look.",
      fields: { name: "Give the event a name.", date: "Give the day of the event.", bottles: "Say which bottles were opened." },
    });
    expect(listEvents(getDb())).toEqual([]);
  });

  it("refuses a day that has not come", async () => {
    const soon = new Date();
    soon.setDate(soon.getDate() + 3);
    const response = await post({ name: "Dinner", date: dayKey(soon) });
    expect(response.status).toBe(422);
    expect((await response.json()).fields).toEqual({ date: "That day has not come yet." });
  });

  it("refuses more bottles than the cellar holds, and marks none as drunk", async () => {
    const { wineId } = cellar();
    const response = await post({ ...DINNER, open: [{ wineId, bottles: 3 }] });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "There are only 2 bottles of Hollow Oak Cellars Estate Syrah 2021 in the cellar." });
    expect(inCellar(wineId)).toBe(2);
    expect(listEvents(getDb())).toEqual([]);
  });

  it("refuses a bottle that is still in the cellar or already in another event", async () => {
    const { drunk, first } = cellar();
    expect((await post({ ...DINNER, bottleIds: [first] })).status).toBe(409);
    expect((await post({ ...DINNER, bottleIds: [drunk] })).status).toBe(201);
    const again = await post({ name: "Birthday", date: "2026-12-01", bottleIds: [drunk] });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "One of those bottles already belongs to another event." });
  });

  it.each(["not json", "[]", '"dinner"'])("refuses a body that is not an object: %s", async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Send the event as JSON." });
  });

  it("is for signed-in people only", async () => {
    session.signedIn = false;
    expect((await post(DINNER)).status).toBe(401);
    expect(listEvents(getDb())).toEqual([]);
  });
});

describe("GET /api/events and /api/events/:id", () => {
  it("lists events the latest first", async () => {
    const { wineId } = cellar();
    await post({ ...DINNER, open: [{ wineId, bottles: 2 }] });
    await post({ name: "Birthday", date: "2026-12-01" });

    const response = await list();
    expect(response.status).toBe(200);
    expect((await response.json()).events).toEqual([
      { id: expect.any(Number), name: "Birthday", date: "2026-12-01", day: "December 1, 2026", bottles: 0 },
      { id: expect.any(Number), name: "Sunday dinner", date: "2026-11-29", day: "November 29, 2026", bottles: 2 },
    ]);
  });

  it("lists nothing when there are no events", async () => {
    expect(await (await list()).json()).toEqual({ events: [] });
  });

  it("reads one event", async () => {
    const { event } = await (await post({ ...DINNER, note: "Six of us." })).json();
    const response = await get(event.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ event });
  });

  it.each(["41", "0", "abc", "1.5"])("answers 404 for an event that is not there: %s", async (id) => {
    const response = await get(id);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "That event is not on the list." });
  });

  it("is for signed-in people only", async () => {
    session.signedIn = false;
    expect((await list()).status).toBe(401);
    expect((await get(1)).status).toBe(401);
  });
});

describe("PUT /api/events/:id", () => {
  it("changes the details and the bottles", async () => {
    const { wineId, drunk, first } = cellar();
    const { event } = await (await post({ ...DINNER, bottleIds: [drunk] })).json();

    const response = await put(event.id, { name: "Sunday roast", date: "2026-11-28", note: "Rain.", bottleIds: [], open: [{ wineId, bottles: 1 }] });
    expect(response.status).toBe(200);
    expect((await response.json()).event).toMatchObject({
      id: event.id,
      name: "Sunday roast",
      date: "2026-11-28",
      note: "Rain.",
      bottles: [{ bottleId: first, drunkDay: "November 28, 2026" }],
    });
    // The bottle taken out of the event is still drunk.
    expect(getBottle(getDb(), drunk)).toMatchObject({ status: "consumed" });
  });

  it("names what needs another look and changes nothing", async () => {
    const { event } = await (await post(DINNER)).json();
    const response = await put(event.id, { name: "", date: "2026-11-29" });
    expect(response.status).toBe(422);
    expect((await response.json()).fields).toEqual({ name: "Give the event a name." });
    expect((await (await get(event.id)).json()).event.name).toBe("Sunday dinner");
  });

  it("refuses bottles that cannot be had, and changes nothing", async () => {
    const { wineId } = cellar();
    const { event } = await (await post(DINNER)).json();
    const response = await put(event.id, { name: "Renamed", date: "2026-11-29", open: [{ wineId, bottles: 9 }] });
    expect(response.status).toBe(409);
    expect((await (await get(event.id)).json()).event).toMatchObject({ name: "Sunday dinner", bottles: [] });
    expect(inCellar(wineId)).toBe(2);
  });

  it("answers 404 for an event that is not there, 400 for a body it cannot read, 401 when signed out", async () => {
    expect((await put(41, DINNER)).status).toBe(404);
    expect((await put("abc", DINNER)).status).toBe(404);
    const { event } = await (await post(DINNER)).json();
    expect((await put(event.id, "not json")).status).toBe(400);
    session.signedIn = false;
    expect((await put(event.id, DINNER)).status).toBe(401);
  });
});

describe("DELETE /api/events/:id", () => {
  it("deletes the event and leaves its bottles drunk", async () => {
    const { wineId, first } = cellar();
    const { event } = await (await post({ ...DINNER, open: [{ wineId, bottles: 1 }] })).json();

    const response = await remove(event.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect((await get(event.id)).status).toBe(404);
    expect(getBottle(getDb(), first)).toMatchObject({ status: "consumed" });
    expect((await remove(event.id)).status).toBe(404);
  });

  it("is for signed-in people only", async () => {
    const { event } = await (await post(DINNER)).json();
    session.signedIn = false;
    expect((await remove(event.id)).status).toBe(401);
    session.signedIn = true;
    expect((await get(event.id)).status).toBe(200);
  });
});

describe("undo from the wine page", () => {
  it("a bottle put back in the cellar leaves its event", async () => {
    const { wineId, first } = cellar();
    const { event } = await (await post({ ...DINNER, open: [{ wineId, bottles: 1 }] })).json();
    const back = await patchBottle(request("PATCH", `/api/bottles/${first}`, { consumed: false }), params(first));
    expect(back.status).toBe(200);
    expect((await (await get(event.id)).json()).event.bottles).toEqual([]);
  });
});
