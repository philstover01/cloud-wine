import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import LogPage from "@/app/log/page";
import HomePage from "@/app/page";
import { Log } from "@/components/Log";
import { addBottle, closeDb, createWine, getDb, updateBottle } from "@/lib/db";
import type { LogBottle } from "@/lib/log/log";
import { SAMPLE_LOG } from "./log/sample";

const DAYS: Record<string, string> = {
  "2026-09-01": "September 1, 2026",
  "2026-09-15": "September 15, 2026",
  "2026-10-01": "October 1, 2026",
  "2026-10-05": "October 5, 2026",
  "2026-10-30": "October 30, 2026",
  "2026-11-10": "November 10, 2026",
  "2026-11-12": "November 12, 2026",
  "2026-11-15": "November 15, 2026",
  "2026-11-20": "November 20, 2026",
  "2026-11-28": "November 28, 2026",
};
const day = (iso: string | null) => (iso ? DAYS[iso.slice(0, 10)] : "");
const BOTTLES: LogBottle[] = SAMPLE_LOG.map((entry) => ({ ...entry, addedDay: day(entry.addedAt), drunkDay: day(entry.consumedAt), event: null }));

const list = () => screen.getByRole("region", { name: "Every bottle" });
const rows = () => within(list()).queryAllByRole("listitem");
const producers = () => rows().map((row) => row.querySelector("span span")?.textContent);
const select = (name: string) => screen.getByRole("combobox", { name });

afterEach(() => window.history.replaceState(null, "", "/"));

describe("the full log", () => {
  it("lists every bottle, in the cellar and drunk, newest first", () => {
    render(<Log bottles={BOTTLES} />);
    expect(producers()).toEqual([
      "Quinta da Serra Alta",
      "Cave Lumière",
      "Mas de la Garrigue",
      "Clos des Alouettes",
      "Clos des Alouettes",
      "Tarn Hollow",
      "Bodega Sin Lugar",
    ]);
    expect(screen.getByRole("status")).toHaveTextContent("7 bottles of 6 wines: 3 in the cellar, 4 opened");
  });

  it("shows where each wine is from, its vintage, its days and its rating", () => {
    render(<Log bottles={BOTTLES} />);
    const drunk = rows()[5];
    expect(drunk).toHaveTextContent("Tarn Hollow");
    expect(drunk).toHaveTextContent("Old Vine Grenache 2014");
    expect(drunk).toHaveTextContent("Barossa · Australia");
    expect(drunk).toHaveTextContent("Opened November 20, 2026");
    expect(drunk).toHaveTextContent("Added October 1, 2026");
    expect(drunk).toHaveTextContent("Rated 4 out of 5");
    expect(drunk).toHaveTextContent("★★★★☆");
    expect(drunk).toHaveTextContent("Opened with the lamb.");

    const kept = rows()[0];
    expect(kept).toHaveTextContent("In the cellar");
    expect(kept).toHaveTextContent("Vintage 2019");
    expect(kept).toHaveTextContent("Added November 15, 2026");
    expect(kept).not.toHaveTextContent("Rated");

    // Non-vintage says so; a drunk bottle with no rating shows none.
    expect(rows()[1]).toHaveTextContent("Brut NV");
    expect(rows()[1]).not.toHaveTextContent("★");
  });

  it("links each line to its wine", () => {
    render(<Log bottles={BOTTLES} />);
    expect(within(rows()[5]).getByRole("link")).toHaveAttribute("href", "/wines/1");
  });

  it("puts a case added on one day on one line", () => {
    const first = BOTTLES[3];
    const kase = Array.from({ length: 12 }, (_, i) => ({ ...first, bottleId: 100 + i }));
    render(<Log bottles={kase} />);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent("12 bottles");
    expect(screen.getByRole("status")).toHaveTextContent("12 bottles of 1 wine: 12 in the cellar, 0 opened");
  });

  it("can be put in another order", () => {
    render(<Log bottles={BOTTLES} />);
    expect(within(select("Order")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Newest first",
      "Oldest first",
      "Last opened first",
      "Producer, A to Z",
      "Oldest vintage first",
      "Youngest vintage first",
      "Best rated first",
      "Place, A to Z",
    ]);

    fireEvent.change(select("Order"), { target: { value: "rating" } });
    expect(producers().slice(0, 3)).toEqual(["Clos des Alouettes", "Tarn Hollow", "Bodega Sin Lugar"]);

    fireEvent.change(select("Order"), { target: { value: "producer" } });
    expect(producers()[0]).toBe("Bodega Sin Lugar");
    expect(producers().at(-1)).toBe("Tarn Hollow");

    fireEvent.change(select("Order"), { target: { value: "vintage-old" } });
    expect(producers()[0]).toBe("Tarn Hollow");
    expect(producers().at(-1)).toBe("Cave Lumière");
  });

  it("can be narrowed to the cellar or to bottles drunk, by colour, by place, and searched", () => {
    render(<Log bottles={BOTTLES} />);

    fireEvent.change(select("In the cellar or opened"), { target: { value: "drunk" } });
    expect(rows()).toHaveLength(4);
    expect(screen.getByRole("status")).toHaveTextContent("4 bottles of 4 wines match: 0 in the cellar, 4 opened");

    fireEvent.change(select("Color"), { target: { value: "white" } });
    expect(producers()).toEqual(["Cave Lumière", "Clos des Alouettes"]);

    fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
    expect(rows()).toHaveLength(7);

    fireEvent.change(select("Country or region"), { target: { value: JSON.stringify(["France", "Loire"]) } });
    expect(producers()).toEqual(["Clos des Alouettes", "Clos des Alouettes"]);
    fireEvent.change(select("Country or region"), { target: { value: "" } });

    fireEvent.change(screen.getByRole("searchbox", { name: "Search the log" }), { target: { value: "lamb" } });
    expect(producers()).toEqual(["Tarn Hollow"]);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zinfandel" } });
    expect(rows()).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent("Nothing in the log matches.");
  });

  it("keeps the order when the filters are cleared", () => {
    render(<Log bottles={BOTTLES} />);
    fireEvent.change(select("Order"), { target: { value: "oldest" } });
    fireEvent.change(select("Color"), { target: { value: "red" } });
    fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
    expect(select("Order")).toHaveValue("oldest");
    expect(producers()[0]).toBe("Bodega Sin Lugar");
  });

  it("keeps the view in the page address, and opens with the one found there", () => {
    const { unmount } = render(<Log bottles={BOTTLES} />);
    fireEvent.change(select("In the cellar or opened"), { target: { value: "drunk" } });
    fireEvent.change(select("Order"), { target: { value: "rating" } });
    expect(window.location.search).toBe("?show=drunk&sort=rating");
    unmount();

    render(<Log bottles={BOTTLES} />);
    expect(select("In the cellar or opened")).toHaveValue("drunk");
    expect(select("Order")).toHaveValue("rating");
    expect(rows()).toHaveLength(4);
  });

  it("offers the whole log as a CSV file and as a JSON file", () => {
    render(<Log bottles={BOTTLES} />);
    const csv = screen.getByRole("link", { name: "Export CSV" });
    const json = screen.getByRole("link", { name: "Export JSON" });
    expect(csv).toHaveAttribute("href", "/api/log/export?format=csv");
    expect(json).toHaveAttribute("href", "/api/log/export?format=json");
    expect(csv).toHaveAttribute("download");
    expect(json).toHaveAttribute("download");
  });

  it("has nothing to tap under 44px tall, and a search field that does not zoom the phone", () => {
    render(<Log bottles={BOTTLES} />);
    for (const name of ["In the cellar or opened", "Color", "Country or region", "Order"]) expect(select(name)).toHaveClass("min-h-11");
    expect(screen.getByRole("searchbox")).toHaveClass("min-h-12", "text-base");
    for (const name of ["Export CSV", "Export JSON"]) expect(screen.getByRole("link", { name })).toHaveClass("min-h-12");
  });

  it("says so when nothing has been logged, and offers no export", () => {
    render(<Log bottles={[]} />);
    expect(screen.getByText(/Nothing has been logged yet/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Export CSV" })).not.toBeInTheDocument();
  });
});

describe("the log page and the way to it", () => {
  let dataDir: string;
  const previousDataDir = process.env.DATA_DIR;
  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-log-page-"));
    process.env.DATA_DIR = dataDir;
  });
  afterEach(() => {
    closeDb();
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  /** Original sample data: one wine, one bottle drunk and one kept (or both drunk). */
  function fill({ allDrunk = false } = {}) {
    const db = getDb();
    const wine = createWine(db, { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021, country: "United States" });
    const first = addBottle(db, { wineId: wine.id, addedAt: "2026-11-01T12:00:00.000Z" });
    const second = addBottle(db, { wineId: wine.id, addedAt: "2026-11-02T12:00:00.000Z" });
    const drunk = { status: "consumed" as const, consumedAt: "2026-11-20T12:00:00.000Z", rating: 3 };
    updateBottle(db, first.id, drunk);
    if (allDrunk) updateBottle(db, second.id, drunk);
  }

  it("shows the log from the database, leaving the way back to the top bar", async () => {
    fill();
    render(await LogPage({}));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("The full log");
    expect(screen.queryByRole("link", { name: "Back to the cellar" })).toBeNull();
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toHaveTextContent("Added November 2, 2026");
    expect(rows()[1]).toHaveTextContent("Opened November 20, 2026");
    expect(screen.getByRole("status")).toHaveTextContent("2 bottles of 1 wine: 1 in the cellar, 1 opened");
  });

  it("opens with the view in its address", async () => {
    fill();
    window.history.replaceState(null, "", "/log?show=drunk");
    render(await LogPage({ searchParams: Promise.resolve({ show: "drunk" }) }));
    expect(rows()).toHaveLength(1);
    expect(select("In the cellar or opened")).toHaveValue("drunk");
  });

  it("says so when nothing has been logged", async () => {
    render(await LogPage({}));
    expect(screen.getByText(/Nothing has been logged yet/)).toBeInTheDocument();
  });

  it("is one tap from the cellar home", async () => {
    fill();
    render(await HomePage({}));
    const link = screen.getByRole("link", { name: "The full log" });
    expect(link).toHaveAttribute("href", "/log");
    expect(link).toHaveClass("min-h-11");
    // Events sit beside it.
    const events = screen.getByRole("link", { name: "Events" });
    expect(events).toHaveAttribute("href", "/events");
    expect(events).toHaveClass("min-h-11");
  });

  it("is still reachable when every bottle has been drunk, and absent from a brand-new cellar", async () => {
    fill({ allDrunk: true });
    const { unmount } = render(await HomePage({}));
    expect(screen.getByText(/Start by photographing a label/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "The full log" })).toHaveAttribute("href", "/log");
    expect(screen.getByRole("link", { name: "Events" })).toHaveAttribute("href", "/events");
    unmount();
    closeDb();

    process.env.DATA_DIR = fs.mkdtempSync(path.join(dataDir, "new-"));
    render(await HomePage({}));
    expect(screen.queryByRole("link", { name: "The full log" })).not.toBeInTheDocument();
  });
});
