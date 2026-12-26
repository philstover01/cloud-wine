import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WALK_STORAGE_KEY, WalkTheRack } from "@/components/WalkTheRack";
import { STUB_FIXTURES } from "@/lib/ai/stub/fixtures";
import { type CabinetPicture, SECTION_EXAMPLES } from "@/lib/cabinet/layout";

const barolo = STUB_FIXTURES.find((f) => f.id === "vennaro-barolo-2016")!.label;

/** Original sample layout: a small rack with a row two deep and a row of one. */
const picture = (placed: CabinetPicture["placed"] = []): CabinetPicture => ({
  cabinets: [
    {
      id: 1,
      name: "Wine cabinet",
      sections: [
        {
          id: 10,
          name: "Left rack",
          rows: [
            { id: 100, number: 1, across: 1, depth: 2, bin: null },
            { id: 101, number: 2, across: 1, depth: 1, bin: null },
          ],
        },
      ],
    },
  ],
  placed,
});

const photo = (n: number) => `2026/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.jpg`;

function stubServer(save: { ok: boolean; body: unknown } = { ok: true, body: { bottles: [{ bottleId: 1, wineId: 1 }, { bottleId: 2, wineId: 1 }] } }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  let uploads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      let reply: { ok: boolean; body: unknown };
      if (url === "/api/photos") {
        calls.push({ url, method, body: null });
        reply = { ok: true, body: { id: photo(++uploads) } };
      } else if (url === "/api/labels/read") {
        calls.push({ url, method, body: JSON.parse(String(init?.body)) });
        reply = { ok: true, body: { details: barolo } };
      } else if (url === "/api/cabinet/walk") {
        calls.push({ url, method, body: JSON.parse(String(init?.body)) });
        reply = save;
      } else if (url.startsWith("/api/photos/") && method === "DELETE") {
        calls.push({ url, method, body: null });
        reply = { ok: true, body: {} };
      } else throw new Error(`Unexpected request to ${url}`);
      return { ok: reply.ok, status: reply.ok ? 200 : 409, json: async () => reply.body };
    }),
  );
  return calls;
}

const prepare = async (file: Blob) => file;
const shoot = () =>
  fireEvent.change(screen.getByLabelText("Take the photo"), { target: { files: [new File(["x"], "label.jpg", { type: "image/jpeg" })] } });
/** The place the walk names, on its two lines. */
const place = () => screen.getByRole("heading", { level: 2 });

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Walk the rack", () => {
  it("names each place, moves on by itself, and saves each row in its places after one check", async () => {
    const calls = stubServer();
    render(<WalkTheRack picture={picture()} prepare={prepare} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    expect(place()).toHaveTextContent("Left rack · row 1 Front");
    expect(screen.getByRole("progressbar", { name: "Where you are in the rack" })).toHaveAttribute("aria-valuetext", "Row 1 of 2");
    expect(screen.getByRole("button", { name: "Same wine as the last one" })).toBeDisabled();

    shoot();
    expect(place()).toHaveTextContent("Left rack · row 1 Second back");
    await waitFor(() => expect(screen.getByText("Castello Vennaro Rocche Alte 2016")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Same wine as the last one" }));
    expect(screen.getByText("Row 1 is done.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check row 1" }));
    expect(screen.getByRole("heading", { name: "Check row 1" })).toBeInTheDocument();
    expect(screen.getByText(/Same wine as the last one:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save 2 bottles in place" }));

    await waitFor(() => expect(place()).toHaveTextContent("Left rack · row 2"));
    const saved = calls.find((call) => call.url === "/api/cabinet/walk")!.body as { bottles: Record<string, unknown>[] };
    expect(saved.bottles).toMatchObject([
      { photoId: photo(1), rowId: 100, across: 1, depth: 1, wine: { producer: barolo.producer } },
      { photoId: null, rowId: 100, across: 1, depth: 2, wine: { producer: barolo.producer } },
    ]);
    expect(screen.getByText(/2 bottles saved/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Skip this place" }));
    expect(screen.getByText("That is the end of the rack.")).toBeInTheDocument();
    expect(window.localStorage.getItem(WALK_STORAGE_KEY)).toBeNull();
  });

  it("a count moves the walk on that many places, stopping at the end of the row", async () => {
    stubServer();
    render(<WalkTheRack picture={picture()} prepare={prepare} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    expect(screen.getByLabelText("How many bottles?")).toHaveValue("1");
    fireEvent.change(screen.getByLabelText("How many bottles?"), { target: { value: "3" } });
    shoot();

    expect(screen.getByText("Row 1 is done.")).toBeInTheDocument();
    expect(screen.getByText("2 in row 1, which is full from there. Walk on for the other one.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check row 1" }));
    expect(screen.getByRole("button", { name: "Save 2 bottles in place" })).toBeInTheDocument();
  });

  it("Back one goes back to the place and drops its photo", async () => {
    const calls = stubServer();
    render(<WalkTheRack picture={picture()} prepare={prepare} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    expect(screen.getByRole("button", { name: "Back one" })).toBeDisabled();
    shoot();
    await waitFor(() => expect(calls.some((call) => call.url === "/api/labels/read")).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Back one" }));
    expect(place()).toHaveTextContent("Left rack · row 1 Front");
    await waitFor(() => expect(calls).toContainEqual({ url: `/api/photos/${photo(1)}`, method: "DELETE", body: null }));
  });

  it("Skip this place moves on, and the walk passes over places that already hold a bottle", () => {
    stubServer();
    const placed = [{ bottleId: 9, wineId: 3, rowId: 100, across: 1, depth: 2, wine: "Domaine Lambert Les Pierres 2020", status: null, address: "" }];
    render(<WalkTheRack picture={picture(placed)} prepare={prepare} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip this place" }));
    expect(place()).toHaveTextContent("Left rack · row 2");
    expect(screen.queryByRole("list", { name: "Just walked" })).toBeNull();
  });

  it("can be paused and picked up later at the same place", async () => {
    stubServer();
    const { unmount } = render(<WalkTheRack picture={picture()} prepare={prepare} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    shoot();
    await waitFor(() => expect(screen.getByText("Castello Vennaro Rocche Alte 2016")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Pause, finish later" })).toHaveAttribute("href", "/cabinet");
    unmount();

    render(<WalkTheRack picture={picture()} prepare={prepare} />);
    await act(async () => {});
    expect(screen.getByText("Left rack · row 1 · second back")).toBeInTheDocument();
    expect(screen.getByText("1 bottle still to check.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pick up where you left off" }));
    expect(place()).toHaveTextContent("Left rack · row 1 Second back");
    // The kept photo is still the wine "Same wine as the last one" repeats.
    fireEvent.click(screen.getByRole("button", { name: "Same wine as the last one" }));
    expect(screen.getByText("Row 1 is done.")).toBeInTheDocument();
  });

  it("drops a kept walk whose rack is gone, and a new walk starts from the choice", async () => {
    window.localStorage.setItem(WALK_STORAGE_KEY, JSON.stringify({ walk: { sectionId: 99, startRow: 1, entries: [] }, shots: {} }));
    render(<WalkTheRack picture={picture()} prepare={prepare} />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Start walking" })).toBeInTheDocument();
    expect(window.localStorage.getItem(WALK_STORAGE_KEY)).toBeNull();
  });

  it("says where a save was refused", async () => {
    stubServer({ ok: false, body: { error: "Another bottle is in that place. Pick a free one.", index: 0 } });
    render(<WalkTheRack picture={picture()} prepare={prepare} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    shoot();
    await waitFor(() => expect(screen.getByText("Castello Vennaro Rocche Alte 2016")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Skip this place" }));
    fireEvent.click(screen.getByRole("button", { name: "Check row 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save 1 bottle in place" }));
    expect(await screen.findByText("Left rack · row 1 · front: Another bottle is in that place. Pick a free one.")).toBeInTheDocument();
  });

  it("asks for the cabinet to be set up first when it has no racks", () => {
    render(<WalkTheRack picture={{ cabinets: [], placed: [] }} prepare={prepare} />);
    expect(screen.getByRole("link", { name: "Set up the cabinet" })).toHaveAttribute("href", "/cabinet/setup");
  });
});

/** Phil's own racks: 19 rows of 2 sides by 3 deep, then 2 rows of 3 deep. */
const pegRacks = (placed: CabinetPicture["placed"] = []): CabinetPicture => ({
  cabinets: [
    {
      id: 1,
      name: "Wine cabinet",
      sections: ["Left rack", "Middle rack", "Right rack"].map((name, s) => ({
        id: 10 + s,
        name,
        rows: SECTION_EXAMPLES[0].rows.map((shape, index) => ({ ...shape, id: 100 * (s + 1) + index, number: index + 1 })),
      })),
    },
  ],
  placed,
});

describe("passing what is empty", () => {
  const start = (placed: CabinetPicture["placed"] = []) => {
    const calls = stubServer({ ok: true, body: { bottles: [{ bottleId: 1, wineId: 1 }] } });
    render(<WalkTheRack picture={pegRacks(placed)} prepare={prepare} />);
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    return calls;
  };
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const says = (words: string) => expect(screen.getByText(words)).toHaveAttribute("role", "status");

  it("skips a place, the side, and the row, says where it went, and Back one undoes each", () => {
    start();
    expect(place()).toHaveTextContent("Left rack · row 1 Left side · front");
    press("Skip this place");
    expect(place()).toHaveTextContent("Left rack · row 1 Left side · second back");
    says("Moved to left side, second back");
    press("Skip to the other side");
    expect(place()).toHaveTextContent("Left rack · row 1 Right side · front");
    says("Moved to right side, front");
    expect(screen.queryByRole("button", { name: "Skip to the other side" })).toBeNull();
    press("Skip to the next row");
    expect(place()).toHaveTextContent("Left rack · row 2 Left side · front");
    says("Moved to row 2, left side, front");

    press("Back one");
    expect(place()).toHaveTextContent("Left rack · row 1 Right side · front");
    press("Back one");
    expect(place()).toHaveTextContent("Left rack · row 1 Left side · second back");
    press("Back one");
    expect(place()).toHaveTextContent("Left rack · row 1 Left side · front");
    expect(screen.getByRole("button", { name: "Back one" })).toBeDisabled();
  });

  it("flashes only the words of the place that changed", () => {
    start();
    const flashing = () => [...place().querySelectorAll('[class*="motion-safe:animate-changed"]')].map((word) => word.textContent);
    expect(flashing()).toEqual([]);
    press("Skip this place");
    expect(flashing()).toEqual(["second back"]);
    press("Skip to the next row");
    expect(flashing()).toEqual(["Left rack · row 2", "front"]);
  });

  it("goes to a row picked from the list, or tapped in the rack", () => {
    start([{ bottleId: 9, wineId: 3, rowId: 106, across: 1, depth: 1, wine: "Domaine Lambert Les Pierres 2020", status: null, address: "" }]);
    fireEvent.change(screen.getByLabelText("Go to a row"), { target: { value: "106" } });
    // Its first free place: the front holds a bottle.
    expect(place()).toHaveTextContent("Left rack · row 7 Left side · second back");
    const rows = within(screen.getByRole("list", { name: "Rows in this rack" }));
    expect(rows.getAllByRole("button")).toHaveLength(21);
    expect(rows.getByRole("button", { name: "Row 7, 1 of 6 filled" })).toHaveAttribute("aria-current", "true");
    fireEvent.click(rows.getByRole("button", { name: "Row 20, 0 of 3 filled" }));
    expect(place()).toHaveTextContent("Left rack · row 20 Front");
    expect(screen.queryByRole("button", { name: "Skip to the other side" })).toBeNull();
    press("Skip to the next row");
    press("Skip to the end");
    expect(screen.getByText("That is the end of the rack.")).toBeInTheDocument();
    expect(screen.getByText("No bottles recorded.")).toBeInTheDocument();
    press("Back one");
    expect(place()).toHaveTextContent("Left rack · row 21 Front");
  });

  it("shows the row as dots, and tapping one moves the walk there", async () => {
    start([{ bottleId: 9, wineId: 3, rowId: 100, across: 2, depth: 3, wine: "Domaine Lambert Les Pierres 2020", status: null, address: "" }]);
    const dots = within(screen.getByRole("group", { name: "Places in row 1" }));
    press("Skip this place");
    shoot();
    expect(dots.getAllByRole("button").map((dot) => dot.getAttribute("aria-label"))).toEqual([
      "Left side, front: skipped",
      "Right side, front: empty",
      "Left side, second back: holds a bottle",
      "Right side, second back: empty",
      "Left side, third back: you are here",
      "Right side, third back: holds a bottle",
    ]);
    expect(dots.getByRole("button", { name: "Right side, third back: holds a bottle" })).toBeDisabled();
    fireEvent.click(dots.getByRole("button", { name: "Right side, second back: empty" }));
    expect(place()).toHaveTextContent("Left rack · row 1 Right side · second back");
    // Back to one that was passed by.
    fireEvent.click(dots.getByRole("button", { name: "Left side, front: skipped" }));
    expect(place()).toHaveTextContent("Left rack · row 1 Left side · front");
    press("Back one");
    expect(place()).toHaveTextContent("Left rack · row 1 Right side · second back");
    await waitFor(() => expect(screen.getByText("Castello Vennaro Rocche Alte 2016")).toBeInTheDocument());
  });

  it("saves nothing for the places skipped", async () => {
    const calls = start();
    press("Skip this place");
    press("Skip to the other side");
    shoot();
    await waitFor(() => expect(screen.getByText("Castello Vennaro Rocche Alte 2016")).toBeInTheDocument());
    press("Skip to the next row");
    expect(screen.getByText("Row 1 is done.")).toBeInTheDocument();
    press("Check row 1");
    press("Save 1 bottle in place");
    await waitFor(() => expect(place()).toHaveTextContent("Left rack · row 2 Left side · front"));
    const saved = calls.filter((call) => call.url === "/api/cabinet/walk").map((call) => (call.body as { bottles: unknown[] }).bottles);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toHaveLength(1);
    expect(saved[0][0]).toMatchObject({ rowId: 100, across: 2, depth: 1 });
  });

  it("starts from any place", () => {
    stubServer();
    render(<WalkTheRack picture={pegRacks()} prepare={prepare} />);
    fireEvent.click(screen.getByLabelText(/^Middle rack/));
    fireEvent.change(screen.getByLabelText("Start at row"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Right side, second back: empty" }));
    fireEvent.click(screen.getByRole("button", { name: "Start walking" }));
    expect(place()).toHaveTextContent("Middle rack · row 5 Right side · second back");
    press("Skip this place");
    expect(place()).toHaveTextContent("Middle rack · row 5 Right side · third back");
  });
});
