import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import HomePage from "@/app/page";
import { Cellar } from "@/components/Cellar";
import { StatusChip } from "@/components/StatusChip";
import type { CellarWine } from "@/lib/cellar/list";
import { NO_FILTERS, sortByUrgency } from "@/lib/cellar/list";
import { addBottle, addResearch, closeDb, createWine, getDb } from "@/lib/db";

let nextId = 1;
/** Original sample data. */
function wine(changes: Partial<CellarWine>): CellarWine {
  return {
    id: nextId++,
    producer: "Halden Brook",
    name: "Estate Red",
    vintage: 2020,
    appellation: null,
    region: null,
    country: null,
    grapes: [],
    colour: "red",
    bottles: 1,
    status: "ready",
    window: { readyFrom: 2024, peak: 2028, drinkBy: 2034 },
    own: { readyFrom: false, peak: false, drinkBy: false },
    confidence: "medium",
    photo: null,
    research: "done",
    ...changes,
  };
}

const CELLAR = sortByUrgency([
  wine({ id: 101, producer: "Tarn Hollow", name: "Old Vine Grenache", vintage: 2014, region: "Barossa", country: "Australia", grapes: ["Grenache"], status: "past", window: { readyFrom: 2017, peak: 2020, drinkBy: 2024 }, bottles: 1, confidence: "low" }),
  wine({ id: 102, producer: "Clos des Alouettes", name: "Sancerre", vintage: 2022, appellation: "Sancerre", region: "Loire", country: "France", grapes: ["Sauvignon Blanc"], colour: "white", status: "drink_up", window: { readyFrom: 2023, peak: 2024, drinkBy: 2026 }, bottles: 2, confidence: "high", photo: "/api/photos/2026/11111111-1111-4111-8111-111111111111.jpg" }),
  wine({ id: 103, producer: "Poggio Sereno", name: "Riserva", vintage: 2016, region: "Tuscany", country: "Italy", status: "peak", window: { readyFrom: 2022, peak: 2026, drinkBy: 2032 }, bottles: 3, own: { readyFrom: false, peak: true, drinkBy: false } }),
  wine({ id: 104, producer: "Mas de la Garrigue", name: "Rouge", vintage: 2021, region: "Rhône", country: "France", grapes: ["Syrah"], status: "ready", window: { readyFrom: 2024, peak: 2029, drinkBy: 2035 }, bottles: 6 }),
  wine({ id: 105, producer: "Quinta da Serra Alta", name: "Vintage", vintage: 2019, region: "Douro", country: "Portugal", status: "hold", window: { readyFrom: 2034, peak: 2045, drinkBy: 2060 }, bottles: 1 }),
  wine({ id: 106, producer: "Cave Lumière", name: "Brut", vintage: null, country: "France", colour: "white", status: null, window: { readyFrom: null, peak: null, drinkBy: null }, confidence: null, bottles: 1 }),
]);

const list = () => screen.getByRole("region", { name: "In the cellar" });
const rows = () => within(list()).getAllByRole("listitem");
// The producer is the bold start of each row's first line.
const producers = () => rows().map((row) => row.querySelector(".font-semibold")?.textContent);

afterEach(() => window.history.replaceState(null, "", "/"));

describe("status chip", () => {
  it("is always a word, with the status colour beside it", () => {
    const words = { hold: "Hold", ready: "Ready", peak: "Peak", drink_up: "Drink up", past: "Past" } as const;
    for (const [status, word] of Object.entries(words) as [keyof typeof words, string][]) {
      const { container, unmount } = render(<StatusChip status={status} />);
      expect(container).toHaveTextContent(new RegExp(`^${word}$`));
      const dot = container.querySelector("[aria-hidden]");
      expect(dot?.className).toContain(`bg-status-${status.replace("_", "-")}`);
      // The word itself is in Ink, so it is readable on white.
      expect(container.firstElementChild).toHaveClass("text-ink");
      unmount();
    }
  });

  it("says so when a wine has no window yet", () => {
    const { container } = render(<StatusChip status={null} />);
    expect(container).toHaveTextContent("No window yet");
    expect(container.querySelector("[aria-hidden]")).toBeNull();
  });
});

describe("cellar list", () => {
  it("shows every wine in the order given, with its status and bottle count", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    expect(producers()).toEqual(["Tarn Hollow", "Clos des Alouettes", "Poggio Sereno", "Mas de la Garrigue", "Quinta da Serra Alta", "Cave Lumière"]);

    const sancerre = rows()[1];
    expect(sancerre).toHaveTextContent("2 bottles");
    expect(sancerre).toHaveTextContent("Sancerre 2022");
    expect(within(sancerre).getByText("Drink up")).toBeInTheDocument();
    expect(sancerre).toHaveTextContent("Drink by 2026");
    expect(sancerre).toHaveTextContent("High confidence");
    expect(sancerre.querySelector("img")).toHaveAttribute("src", "/api/photos/2026/11111111-1111-4111-8111-111111111111.jpg");

    expect(rows()[0]).toHaveTextContent("1 bottle");
    expect(rows()[0]).toHaveTextContent("Was best by 2024");
    expect(rows()[4]).toHaveTextContent("Ready from 2034");
    expect(rows()[5]).toHaveTextContent("Brut NV");
    expect(rows()[5]).toHaveTextContent("No window yet");
    expect(screen.getByRole("status")).toHaveTextContent("14 bottles of 6 wines");
  });

  it("groups the list under status headings in urgency order, with counts", () => {
    render(<Cellar wines={[...CELLAR, wine({ id: 107, producer: "Bramble Ridge", status: "ready", bottles: 2 })]} year={2026} />);
    const headings = within(list()).getAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "Past1 bottle",
      "Drink up2 bottles, 1 wine",
      "Peak3 bottles, 1 wine",
      "Ready8 bottles, 2 wines",
      "Hold1 bottle",
      "No window yet1 bottle",
    ]);
    const ready = screen.getByRole("region", { name: /^Ready/ });
    expect(within(ready).getAllByRole("listitem").map((row) => row.querySelector(".font-semibold")?.textContent)).toEqual([
      "Mas de la Garrigue",
      "Bramble Ridge",
    ]);
  });

  it("keeps only the groups that match a filter", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "hold" } });
    expect(within(list()).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Hold1 bottle"]);
  });

  it("keeps each row compact: a small photo, who and what on one line, then status, dates and confidence", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    const sancerre = rows()[1];
    expect(sancerre.querySelector("img")?.parentElement).toHaveClass("h-11", "w-8");
    expect(within(sancerre).getByRole("link")).toHaveClass("min-h-14");
    expect(sancerre.querySelector(".font-semibold")?.parentElement).toHaveTextContent(/^Clos des Alouettes Sancerre 2022$/);
    // The place is not shown on the row (it is still searchable).
    expect(sancerre).not.toHaveTextContent("Loire");
  });

  it("says a date is the person's own in place of the research's confidence", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    expect(rows()[2]).toHaveTextContent("At its best now");
    expect(rows()[2]).toHaveTextContent("your date");
    expect(rows()[2]).not.toHaveTextContent("confidence");
  });

  it("links each wine to its own screen", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    expect(within(rows()[0]).getByRole("link")).toHaveAttribute("href", "/wines/101");
  });

  it("has a drink soon strip of the wines whose window has closed or is closing", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    const strip = screen.getByRole("region", { name: "Drink soon" });
    const cards = within(strip).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent("Tarn Hollow");
    expect(cards[0]).toHaveTextContent("Past");
    expect(cards[1]).toHaveTextContent("Clos des Alouettes");
    expect(cards[1]).toHaveTextContent("Drink up");
  });

  it("has no strip when nothing is pressing", () => {
    render(<Cellar wines={CELLAR.filter((w) => w.status === "ready" || w.status === "hold")} year={2026} />);
    expect(screen.queryByRole("region", { name: "Drink soon" })).toBeNull();
  });

  it("searches as you type, and puts the strip away while narrowing", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the cellar" }), { target: { value: "syrah" } });
    expect(producers()).toEqual(["Mas de la Garrigue"]);
    expect(screen.getByRole("status")).toHaveTextContent("6 bottles of 1 wine match");
    expect(screen.queryByRole("region", { name: "Drink soon" })).toBeNull();
    expect(window.location.search).toBe("?q=syrah");
  });

  it("filters by colour, by place at any rung, and by status", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    const colour = screen.getByRole("combobox", { name: "Color" });
    const place = screen.getByRole("combobox", { name: "Place" });
    const status = screen.getByRole("combobox", { name: "Status" });

    fireEvent.change(colour, { target: { value: "white" } });
    expect(producers()).toEqual(["Clos des Alouettes", "Cave Lumière"]);
    fireEvent.change(colour, { target: { value: "" } });

    fireEvent.change(place, { target: { value: JSON.stringify(["France"]) } });
    expect(producers()).toEqual(["Clos des Alouettes", "Mas de la Garrigue", "Cave Lumière"]);
    fireEvent.change(place, { target: { value: JSON.stringify(["France", "Loire Valley"]) } });
    expect(producers()).toEqual(["Clos des Alouettes"]);
    expect(new URLSearchParams(window.location.search).get("place")).toBe("France›Loire Valley");
    // A rung the wine never named: the table knows Sancerre sits under the Centre-Loire.
    fireEvent.change(place, { target: { value: JSON.stringify(["France", "Loire Valley", "Centre-Loire"]) } });
    expect(producers()).toEqual(["Clos des Alouettes"]);
    fireEvent.change(place, { target: { value: "" } });

    fireEvent.change(status, { target: { value: "hold" } });
    expect(producers()).toEqual(["Quinta da Serra Alta"]);
    fireEvent.change(status, { target: { value: "none" } });
    expect(producers()).toEqual(["Cave Lumière"]);
  });

  it("offers only the colours, places and statuses that are in the cellar", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    const options = (name: string) => within(screen.getByRole("combobox", { name })).getAllByRole("option").map((o) => o.textContent?.trim());
    expect(options("Color")).toEqual(["Any color", "Red", "White"]);
    // Every rung from the country down, with its bottles; the table supplies the rungs a wine does not name.
    expect(options("Place")).toEqual([
      "Anywhere",
      "Australia (1)",
      "South Australia (1)",
      "Barossa (1)",
      "France (9)",
      "Loire Valley (2)",
      "Centre-Loire (2)",
      "Sancerre (2)",
      "Rhône Valley (6)",
      "Italy (3)",
      "Tuscany (3)",
      "Portugal (1)",
      "Douro (1)",
    ]);
    expect(options("Status")).toEqual(["Any status", "Past", "Drink up", "Peak", "Ready", "Hold", "No window yet"]);
  });

  it("says when nothing matches and shows everything again on request", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zinfandel" } });
    expect(within(list()).queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent("Nothing in the cellar matches.");

    fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
    expect(rows()).toHaveLength(6);
    expect(screen.queryByRole("button", { name: "Show everything" })).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("starts from the filters in the page address", () => {
    window.history.replaceState(null, "", "/?q=tuscany&status=peak");
    render(<Cellar wines={CELLAR} year={2026} initialFilters={{ ...NO_FILTERS, search: "tuscany", status: "peak" }} />);
    expect(screen.getByRole("searchbox")).toHaveValue("tuscany");
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("peak");
    expect(producers()).toEqual(["Poggio Sereno"]);
  });

  it("goes by the page address when an earlier render is shown again", () => {
    // Coming back from a wine: the list is rendered as it first was, but the address has the filters.
    window.history.replaceState(null, "", "/?colour=white");
    render(<Cellar wines={CELLAR} year={2026} initialFilters={NO_FILTERS} />);
    expect(producers()).toEqual(["Clos des Alouettes", "Cave Lumière"]);
    expect(window.location.search).toBe("?colour=white");
  });

  it("gives every control a thumb-sized target", () => {
    render(<Cellar wines={CELLAR} year={2026} />);
    expect(screen.getByRole("searchbox")).toHaveClass("min-h-11");
    for (const select of screen.getAllByRole("combobox")) expect(select).toHaveClass("min-h-11");
  });
});

describe("home page with a cellar", () => {
  let dataDir: string;
  const previousDataDir = process.env.DATA_DIR;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-home-"));
    process.env.DATA_DIR = dataDir;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ total: 0, researched: 0, failed: 0, waiting: 0, paused: null })));
  });
  afterEach(() => {
    closeDb();
    vi.unstubAllGlobals();
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("welcomes an empty cellar with the way to add a bottle", async () => {
    render(await HomePage({}));
    // The wordmark is in the bar at the top of every screen, not on the page.
    expect(screen.queryByTestId("wordmark")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Nothing in the cellar yet" })).toBeInTheDocument();
    expect(screen.getByText(/Start by photographing a label/)).toBeInTheDocument();
    expect(screen.getByText("Add a bottle")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("lists the cellar most urgent first, with adding a bottle still one tap away", async () => {
    const db = getDb();
    const year = new Date().getFullYear();
    const add = (producer: string, bottles: number, window: [number, number, number] | null) => {
      const wine = createWine(db, { producer, name: "Cuvée", vintage: 2018, colour: "red" });
      for (let i = 0; i < bottles; i++) addBottle(db, { wineId: wine.id });
      if (window) {
        const [readyFrom, peak, drinkBy] = window;
        addResearch(db, { wineId: wine.id, readyFrom, peak, drinkBy, rung: 3, confidence: "low", reason: "Sample." });
      }
    };
    add("Waiting", 2, [year + 3, year + 6, year + 10]);
    add("Closing", 1, [year - 6, year - 3, year]);
    add("Unknown", 1, null);
    add("Over", 3, [year - 10, year - 6, year - 1]);

    render(await HomePage({ searchParams: Promise.resolve({}) }));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "Your cellar" })).toBeInTheDocument();
    expect(screen.queryByTestId("wordmark")).toBeNull();
    // "What should we open?" is under More in the bar at the top, not a button here.
    expect(screen.queryByRole("link", { name: "What should we open?" })).toBeNull();
    expect(producers()).toEqual(["Over", "Closing", "Waiting", "Unknown"]);
    expect(within(list()).getByRole("status")).toHaveTextContent("7 bottles of 4 wines");
    expect(screen.getByText("Add a bottle")).toBeInTheDocument();
    // Script is for the wordmark only: no other heading uses it.
    for (const heading of screen.getAllByRole("heading")) expect(heading).not.toHaveClass("font-display");
  });

  it("opens with the filters in the page address", async () => {
    const db = getDb();
    for (const [producer, colour] of [["Rouge & Co", "red"], ["Blanc & Co", "white"]] as const) {
      const wine = createWine(db, { producer, name: "Cuvée", vintage: 2020, colour });
      addBottle(db, { wineId: wine.id });
    }
    window.history.replaceState(null, "", "/?colour=white");
    render(await HomePage({ searchParams: Promise.resolve({ colour: "white" }) }));
    expect(producers()).toEqual(["Blanc & Co"]);
  });
});
