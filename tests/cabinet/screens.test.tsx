import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/cabinet" }));

import { BottlePlaces } from "@/components/BottlePlaces";
import { CabinetSetup } from "@/components/CabinetSetup";
import { CabinetView, behindWords } from "@/components/CabinetView";
import { PlacePicker } from "@/components/PlacePicker";
import { PlaceStep } from "@/components/PlaceStep";
import { type CabinetPicture, type LayoutRow, SECTION_EXAMPLES, type PlacedBottle } from "@/lib/cabinet/layout";

afterEach(() => {
  vi.unstubAllGlobals();
  router.refresh.mockReset();
});

const rows: LayoutRow[] = SECTION_EXAMPLES[0].rows.map((shape, index) => ({ ...shape, id: 100 + index, number: index + 1 }));

/** Original sample data: one cabinet with two peg racks. */
function picture(placed: Partial<PlacedBottle>[] = []): CabinetPicture {
  return {
    cabinets: [
      {
        id: 1,
        name: "Wine cabinet",
        sections: [
          { id: 10, name: "Left rack", rows },
          { id: 11, name: "Right rack", rows: rows.map((row) => ({ ...row, id: row.id + 100 })) },
        ],
      },
    ],
    placed: placed.map((one, index) => ({
      bottleId: 900 + index,
      wineId: 1,
      rowId: 100,
      across: 1,
      depth: 1,
      wine: "Quinta da Serra Alta Reserve 2019",
      status: "ready",
      address: "",
      ...one,
    })),
  };
}

describe("the place picker", () => {
  it("picks a row, then a free slot, and says the place in words", () => {
    const chosen = vi.fn();
    render(
      <PlacePicker
        picture={picture([{ rowId: 106, across: 1, depth: 1, wineId: 2, wine: "Bodega Monte Claro 2020" }])}
        bottleId={1}
        wineId={1}
        onChoose={chosen}
      />,
    );
    expect(screen.getByRole("button", { name: "Pick a row, then a place" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^Row 7,/ }));
    // The taken slot shows which wine is there and cannot be picked.
    expect(screen.getByRole("radio", { name: "left side, front: Bodega Monte Claro 2020" })).toBeDisabled();
    // The first free slot is picked already.
    const put = screen.getByRole("button", { name: "Put it in Left rack, row 7, left side, second back" });
    fireEvent.click(screen.getByRole("radio", { name: /right side, third back: free/ }));
    fireEvent.click(screen.getByRole("button", { name: "Put it in Left rack, row 7, right side, third back" }));
    expect(put).toBeInTheDocument();
    expect(chosen).toHaveBeenCalledWith({ rowId: 106, across: 2, depth: 3 }, "Left rack, row 7, right side, third back");
  });

  it("suggests the slot behind the same wine", () => {
    render(<PlacePicker picture={picture([{ rowId: 102, across: 2, depth: 1, wineId: 5 }])} bottleId={1} wineId={5} onChoose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Row 3,/ }));
    expect(screen.getByRole("radio", { name: "right side, second back: free, behind the others" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Behind the others of this wine.")).toBeInTheDocument();
  });

  it("switches racks with tabs and keeps every tap target at least 44px", () => {
    render(<PlacePicker picture={picture()} bottleId={1} wineId={1} onChoose={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Right rack" }));
    expect(screen.getByRole("list", { name: "Rows of Right rack" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Row 1,/ }));
    for (const radio of screen.getAllByRole("radio")) expect(radio.className).toMatch(/min-h-12/);
    for (const tab of screen.getAllByRole("tab")) expect(tab.className).toMatch(/min-h-11/);
  });
});

describe("the cabinet view", () => {
  it("tints each row by its most urgent status, with the word, and counts what is filled", () => {
    render(
      <CabinetView
        picture={picture([
          { rowId: 100, across: 1, depth: 1, status: "hold" },
          { rowId: 100, across: 1, depth: 2, status: "drink_up" },
        ])}
      />,
    );
    const row1 = screen.getByRole("button", { name: /^Row 1,/ });
    expect(row1).toHaveTextContent("Drink up");
    expect(row1).toHaveTextContent("2 of 6");
    expect(row1.className).toMatch(/bg-status-drink-up/);
    expect(screen.getByRole("button", { name: /^Row 21,/ })).toHaveTextContent("0 of 3");
    // The legend gives every color its word.
    expect(within(screen.getByRole("list", { name: "What the colors mean" })).getAllByRole("listitem")).toHaveLength(5);
  });

  it("shows a row's bottles front to back when tapped", () => {
    render(<CabinetView picture={picture([{ rowId: 100, across: 2, depth: 2, wine: "Clos des Grives 2018" }])} />);
    fireEvent.click(screen.getByRole("button", { name: /^Row 1,/ }));
    const right = screen.getByRole("list", { name: "Row 1, right side" });
    const items = within(right).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "FrontEmptyPut a bottle here",
      "Second backClos des Grives 2018Ready",
      "Third backEmptyPut a bottle here",
    ]);
  });

  it("finds a wine: marks its rows and says what is in front of each bottle", () => {
    render(
      <CabinetView
        picture={picture([{ rowId: 202, across: 1, depth: 3, wineId: 7 }])}
        found={{
          wineId: 7,
          wine: "Quinta da Serra Alta Reserve 2019",
          placed: [{ bottleId: 1, rowId: 202, address: "Right rack, row 3, left side, third back", inFront: ["Bodega Monte Claro 2020", "Clos des Grives 2018"] }],
          unplaced: 1,
        }}
      />,
    );
    expect(screen.getByText("Behind 2 bottles: Bodega Monte Claro 2020, then Clos des Grives 2018.")).toBeInTheDocument();
    expect(screen.getByText("1 more bottle has no place noted.")).toBeInTheDocument();
    // It opens on the rack that holds the wine.
    expect(screen.getByRole("tab", { name: /Right rack/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: /^Row 3,/ })).toHaveTextContent("this wine");
    expect(behindWords([])).toBeNull();
    expect(behindWords(["A"])).toBe("Behind 1 bottle of A.");
    expect(behindWords(["A", "A"])).toBe("Behind 2 bottles of A.");
    expect(behindWords(["A", "B", "B"])).toBe("Behind 3 bottles: A, then 2 of B.");
  });
});

describe("setting up the cabinet", () => {
  it("adds a peg rack of 19 rows of 6 and 2 of 3 from the example in a couple of taps", async () => {
    const calls: { url: string; method?: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return { ok: true, status: 201, json: async () => ({ section: { id: 1 } }) };
      }),
    );
    render(<CabinetSetup picture={{ cabinets: [{ id: 1, name: "Wine cabinet", sections: [] }], placed: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a rack or shelf" }));
    fireEvent.click(screen.getByRole("button", { name: "Peg rack: 21 rows, 19 of 6 and 2 of 3" }));
    expect(screen.getByText("21 rows, 120 bottles in all")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Row 20" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].url).toBe("/api/cabinet/1/sections");
    const body = calls[0].body as { name: string; rows: unknown[] };
    expect(body.name).toBe("Left rack");
    expect(body.rows).toHaveLength(21);
    expect(body.rows[19]).toEqual({ across: 1, depth: 3 });
    expect(body.rows[0]).toEqual({ across: 2, depth: 3 });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it("marks which rows are the short ones by tapping them", () => {
    render(<CabinetSetup picture={{ cabinets: [{ id: 1, name: "Wine cabinet", sections: [] }], placed: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a rack or shelf" }));
    fireEvent.click(screen.getByRole("button", { name: "Row 1" }));
    expect(screen.getByText("10 rows, 57 bottles in all")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Row 1 holds" })).toBeInTheDocument();
  });

  it("asks again before removing a rack that bottles sit in", async () => {
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        call += 1;
        if (call === 1) return { ok: false, status: 409, json: async () => ({ error: "2 bottles sit in this rack." }) };
        expect(url).toBe("/api/cabinet/sections/10?confirm=1");
        return { ok: true, status: 200, json: async () => ({ removed: true }) };
      }),
    );
    render(<CabinetSetup picture={picture()} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Left rack" }));
    expect(await screen.findByText("2 bottles sit in this rack.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove anyway" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });
});

describe("where is it, after adding", () => {
  it("is left out until a cabinet is set up", async () => {
    const read = vi.fn(async () => ({ cabinets: [], placed: [] }));
    const { container } = render(<PlaceStep bottles={[{ bottleId: 1, wineId: 1 }]} readPicture={read} />);
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("places the first bottle, then offers the same shelf, next slot for the next", async () => {
    let current = picture();
    const read = vi.fn(async () => current);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        current = picture([{ bottleId: 1, rowId: body.rowId, across: body.across, depth: body.depth }]);
        return { ok: true, status: 200, json: async () => ({ place: { address: "Left rack, row 1, left side, front" } }) };
      }),
    );
    render(<PlaceStep bottles={[{ bottleId: 1, wineId: 3 }, { bottleId: 2, wineId: 3 }]} readPicture={read} />);
    expect(await screen.findByRole("heading", { name: "Where are they?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Row 1,/ }));
    fireEvent.click(screen.getByRole("button", { name: "Put it in Left rack, row 1, left side, front" }));
    expect(await screen.findByText("Bottle 1: Left rack, row 1, left side, front")).toBeInTheDocument();
    expect(screen.getByText("Same shelf, next slot.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Put it in Left rack, row 1, left side, second back" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Skip this one" }));
    expect(screen.queryByRole("button", { name: /Put it in/ })).toBeNull();
  });
});

describe("where they are, on the wine page", () => {
  it("offers to set up the cabinet until there is one", () => {
    render(<BottlePlaces wineId={1} bottles={[{ id: 1, place: null }]} hasCabinet={false} />);
    expect(screen.getByRole("link", { name: "Set up the cabinet" })).toHaveAttribute("href", "/cabinet/setup");
  });

  it("lists each bottle's place, with a way to move it and to find the wine", () => {
    render(
      <BottlePlaces
        wineId={4}
        bottles={[
          { id: 1, place: { position: { rowId: 100, across: 1, depth: 1 }, address: "Left rack, row 1, left side, front" } },
          { id: 2, place: null },
        ]}
        hasCabinet
      />,
    );
    expect(screen.getByText("Left rack, row 1, left side, front")).toBeInTheDocument();
    expect(screen.getByText("Not placed yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Find in the cabinet" })).toHaveAttribute("href", "/cabinet?wine=4");
    expect(screen.getByRole("button", { name: "Move for bottle 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose a place for bottle 2" })).toBeInTheDocument();
  });
});
