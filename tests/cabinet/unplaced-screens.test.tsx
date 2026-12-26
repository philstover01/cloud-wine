import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/cabinet", redirect: vi.fn() }));

import CabinetPage from "@/app/cabinet/page";
import HomePage from "@/app/page";
import { CabinetView } from "@/components/CabinetView";
import { ConfirmBottle } from "@/components/ConfirmBottle";
import { ManualAdd } from "@/components/ManualAdd";
import { RapidAdd } from "@/components/RapidAdd";
import { UnplacedBottles } from "@/components/UnplacedBottles";
import { WalkTheRack } from "@/components/WalkTheRack";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";
import { type CabinetPicture, SECTION_EXAMPLES } from "@/lib/cabinet/layout";
import { addCabinet, addSection, assignPlace, cabinetLayout } from "@/lib/cabinet/places";
import type { UnplacedWine } from "@/lib/cabinet/unplaced";
import { saveConfirmedBottle } from "@/lib/cellar/confirm";
import { closeDb, getDb } from "@/lib/db";

const barolo = STUB_FIXTURES.find((f) => f.id === "vennaro-barolo-2016")!.label;
const NAME = "Castello Vennaro Rocche Alte 2016";

const picture: CabinetPicture = {
  cabinets: [
    { id: 1, name: "Wine cabinet", sections: [{ id: 10, name: "Left rack", rows: SECTION_EXAMPLES[0].rows.map((shape, i) => ({ ...shape, id: 100 + i, number: i + 1 })) }] },
  ],
  placed: [{ bottleId: 50, wineId: 9, rowId: 100, across: 1, depth: 1, wine: "Bodega Monte Claro 2020", status: null, address: "" }],
};
const unplaced = (...ids: number[]): UnplacedWine[] => [
  {
    wineId: 1,
    producer: barolo.producer,
    name: barolo.name,
    vintage: barolo.vintage,
    wine: NAME,
    bottles: ids.map((bottleId) => ({ bottleId, addedDay: "December 1, 2026" })),
  },
];
const photo = (n: number) => `2026/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.jpg`;

type Call = { url: string; method: string; body: Record<string, unknown> | null };
/** A server with these bottles not placed. `late` answers the first question about them with an error. */
function server(wines: UnplacedWine[], { late = false } = {}) {
  const calls: Call[] = [];
  let uploads = 0;
  let asked = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      if (url === "/api/cabinet/unplaced") return late && asked++ === 0 ? { ok: false, status: 503, json: async () => null } : ok({ hasRacks: true, wines });
      if (url === "/api/photos") return ok({ id: photo(++uploads) });
      if (url === "/api/labels/read") return ok({ details: barolo });
      if (url === "/api/cabinet") return ok({ cabinets: [], placed: [] });
      if (url.startsWith("/api/wines/")) return ok({});
      calls.push({ url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
      if (url === "/api/bottles" || url === "/api/wines") return ok({ wineId: 1, bottleIds: [7], added: 0, found: 1, matched: true, bottlesInCellar: 1 });
      if (url === "/api/bottles/batch") return ok({ wines: [], bottles: [] });
      if (url === "/api/cabinet/walk") return ok({ bottles: [{ bottleId: 7, wineId: 1 }] });
      if (url.endsWith("/place")) return ok({ place: { address: "Left rack, row 2, right side, front" } });
      throw new Error(`Unexpected request to ${url}`);
    }),
  );
  return calls;
}
const prepare = async (file: Blob) => file;
const shot = () => ({ target: { files: [new File(["x"], "label.jpg", { type: "image/jpeg" })] } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  router.refresh.mockReset();
});

describe("is it one already in the cellar?", () => {
  it("the confirm screen takes it to be one, says so, and sends it", async () => {
    const calls = server(unplaced(7, 8));
    render(<ConfirmBottle photoId={photo(1)} prepare={prepare} />);
    expect(await screen.findByLabelText("One of the 2 already in your cellar")).toBeChecked();
    expect(screen.getByLabelText("No, a new bottle")).not.toBeChecked();
    press("Use the bottle already here");
    expect(await screen.findByRole("heading", { name: "Already in your cellar" })).toBeInTheDocument();
    expect(calls[0].body).toMatchObject({ quantity: 1, existing: true });
  });

  it("the choice can be changed before saving, and follows the count and the wine", async () => {
    const calls = server(unplaced(7));
    render(<ConfirmBottle photoId={photo(1)} prepare={prepare} />);
    await screen.findByLabelText("The one already in your cellar");
    fireEvent.change(screen.getByLabelText("How many bottles?"), { target: { value: "3" } });
    expect(screen.getByLabelText("1 already in your cellar, and 2 new")).toBeChecked();
    expect(screen.getByRole("button", { name: "Add 2 bottles, use 1 already here" })).toBeInTheDocument();
    // Another vintage is another wine: nothing to ask.
    const vintage = screen.getByLabelText("Vintage");
    fireEvent.change(vintage, { target: { value: "2015" } });
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.change(vintage, { target: { value: "2016" } });
    fireEvent.click(screen.getByLabelText("No, 3 new bottles"));
    press("Add to the cellar");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toMatchObject({ quantity: 3 });
    expect(calls[0].body).not.toHaveProperty("existing");
  });

  it("is asked before saving when the list was late, never skipped", async () => {
    const calls = server(unplaced(7), { late: true });
    render(<ConfirmBottle photoId={photo(1)} prepare={prepare} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to the cellar" }));
    expect(await screen.findByText(/may already be in the cellar/)).toBeInTheDocument();
    expect(screen.getByLabelText("The one already in your cellar")).toBeChecked();
    expect(calls).toHaveLength(0);
    press("Use the bottle already here");
    await waitFor(() => expect(calls[0]?.body).toMatchObject({ existing: true }));
  });

  it("adding by hand asks once the wine typed in is one of them", async () => {
    const calls = server(unplaced(7, 8));
    render(<ManualAdd />);
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type("Producer", barolo.producer.toUpperCase());
    type("Wine", barolo.name);
    await act(async () => {});
    expect(screen.queryByLabelText(/already in your cellar/)).toBeNull();
    type("Vintage", String(barolo.vintage));
    expect(screen.getByLabelText("One of the 2 already in your cellar")).toBeChecked();
    fireEvent.click(screen.getByLabelText("No, a new bottle"));
    expect(screen.getByRole("button", { name: "Add to the cellar" })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("One of the 2 already in your cellar"));
    press("Use the bottle already here");
    expect(await screen.findByRole("heading", { name: "Already in your cellar" })).toBeInTheDocument();
    expect(calls).toMatchObject([{ url: "/api/wines", body: { quantity: 1, existing: true } }]);
  });

  it("adding by hand asks before saving when the list was late", async () => {
    const calls = server(unplaced(7), { late: true });
    render(<ManualAdd />);
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type("Producer", barolo.producer);
    type("Wine", barolo.name);
    type("Vintage", String(barolo.vintage));
    await act(async () => {});
    press("Add to the cellar");
    expect(await screen.findByText(/may already be in the cellar/)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByLabelText("No, a new bottle"));
    press("Add to the cellar");
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).not.toHaveProperty("existing");
  });

  it("in Add several bottles, each photo takes from what the ones before it left", async () => {
    const calls = server(unplaced(7));
    render(<RapidAdd prepare={prepare} />);
    fireEvent.change(screen.getByLabelText("Take the first photo"), shot());
    fireEvent.change(screen.getByLabelText("Take the next photo"), shot());
    await waitFor(() => expect(screen.getAllByText(NAME)).toHaveLength(2));
    press("Check 2 bottles");
    const [first, second] = screen.getAllByRole("group", { name: /^Bottle \d of 2$/ });
    expect(within(first).getByLabelText("The one already in your cellar")).toBeChecked();
    expect(within(second).queryByRole("radio")).toBeNull();
    // Say the first is new, and the second may be the one.
    fireEvent.click(within(first).getByLabelText("No, a new bottle"));
    expect(within(second).getByLabelText("The one already in your cellar")).toBeChecked();
    press("Add 1 bottle, use 1 already here");
    await waitFor(() => expect(calls).toHaveLength(1));
    const sent = calls[0].body!.bottles as Record<string, unknown>[];
    expect(sent.map((one) => one.existing)).toEqual([undefined, true]);
  });

  it("in Walk the rack, one photo and its repeats share the choice, and the ones here go first", async () => {
    const calls = server(unplaced(7));
    render(<WalkTheRack picture={picture} prepare={prepare} />);
    press("Start walking");
    fireEvent.change(screen.getByLabelText("Take the photo"), shot());
    await waitFor(() => expect(screen.getByText(NAME)).toBeInTheDocument());
    press("Same wine as the last one");
    press("Skip to the next row");
    press("Check row 1");
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByLabelText("1 already in your cellar, and 1 new")).toBeChecked();
    press("Save 2 bottles in place");
    await waitFor(() => expect(calls).toHaveLength(1));
    const sent = calls[0].body!.bottles as Record<string, unknown>[];
    expect(sent.map((one) => [one.across, one.depth, one.existing])).toEqual([[1, 2, true], [1, 3, undefined]]);
  });
});

describe("placing a bottle in two taps", () => {
  it("the bottle, then a free place in the rack", async () => {
    const calls = server([]);
    render(<UnplacedBottles picture={picture} wines={unplaced(7, 8)} />);
    expect(screen.getByRole("heading", { name: "2 bottles not placed yet" })).toBeInTheDocument();
    press(/Bottle 2, added December 1, 2026/);
    expect(screen.getByRole("button", { name: "Row 1, left side, front: holds a bottle" })).toBeDisabled();
    press("Row 2, right side, front: free");
    expect(await screen.findByText(`${NAME} is in Left rack, row 2, right side, front.`)).toBeInTheDocument();
    expect(calls).toEqual([{ url: "/api/bottles/8/place", method: "PUT", body: { rowId: 101, across: 2, depth: 1 } }]);
    expect(router.refresh).toHaveBeenCalled();
    press("Undo");
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ url: "/api/bottles/8/place", method: "DELETE" }));
  });

  it("a free place in the Cabinet view, then the bottle", async () => {
    const calls = server([]);
    render(<CabinetView picture={picture} unplaced={unplaced(7, 8)} />);
    press(/^Row 2,/);
    press("Empty, right side, front. Put a bottle here");
    const sheet = within(screen.getByRole("region", { name: "A bottle already in the cellar" }));
    fireEvent.click(sheet.getByRole("button", { name: `${NAME}2 not placed` }));
    expect(await screen.findByText(`${NAME} is in Left rack, row 2, right side, front.`)).toBeInTheDocument();
    expect(calls).toEqual([{ url: "/api/bottles/7/place", method: "PUT", body: { rowId: 101, across: 2, depth: 1 } }]);
  });

  it("says so when every bottle has a place", async () => {
    render(<UnplacedBottles picture={picture} wines={[]} />);
    expect(screen.getByRole("heading", { name: "Every bottle has a place" })).toBeInTheDocument();
    await act(async () => {});
  });
});

describe("the count", () => {
  const previous = process.env.DATA_DIR;
  let dataDir: string;
  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-count-"));
    process.env.DATA_DIR = dataDir;
    server([]);
  });
  afterEach(() => {
    closeDb();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const link = () => screen.queryByRole("link", { name: /not placed yet/ });

  it("is on the cellar home and the Cabinet screen, and goes when every bottle has a place", async () => {
    const db = getDb();
    const { bottles } = saveConfirmedBottle(db, { wine: barolo, quantity: 3 });
    // Without a cabinet there is no place to miss.
    const bare = render(await HomePage({}));
    expect(link()).toBeNull();
    bare.unmount();

    addSection(db, addCabinet(db, "Wine cabinet").id, "Left rack", SECTION_EXAMPLES[0].rows);
    const [row] = cabinetLayout(db)[0].sections[0].rows;
    for (const page of [HomePage, CabinetPage]) {
      const shown = render(await page({}));
      expect(link()).toHaveTextContent("3 bottles not placed yet");
      expect(link()).toHaveAttribute("href", "/cabinet/unplaced");
      shown.unmount();
    }
    bottles.forEach((bottle, index) => assignPlace(db, bottle.id, row.id, { across: 1, depth: index + 1 }));
    for (const page of [HomePage, CabinetPage]) {
      const shown = render(await page({}));
      expect(link()).toBeNull();
      shown.unmount();
    }
  });
});
