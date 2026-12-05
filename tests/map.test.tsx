import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

// A stand-in for MapLibre: no WebGL in tests, and no tiles are ever asked for.
const fake = vi.hoisted(() => {
  type Options = Record<string, unknown> & { container: HTMLElement };
  const state = {
    maps: [] as FakeMap[],
    workerUrl: "",
    fail: false,
  };
  class FakeMap {
    zoom = 2;
    removed = false;
    handlers = new Map<string, (event?: unknown) => void>();
    fitBounds = vi.fn();
    easeTo = vi.fn();
    addControl = vi.fn();
    touchZoomRotate = { disableRotation: vi.fn() };
    constructor(public options: Options) {
      if (state.fail) throw new Error("Failed to initialize WebGL");
      state.maps.push(this);
    }
    on(event: string, handler: (event?: unknown) => void) {
      this.handlers.set(event, handler);
      return this;
    }
    getZoom() {
      return this.zoom;
    }
    zoomTo(zoom: number) {
      this.zoom = zoom;
      this.handlers.get("zoomend")?.();
    }
    fire(event: string, data: unknown = {}) {
      this.handlers.get(event)?.(data);
    }
    remove() {
      this.removed = true;
    }
  }
  class FakeMarker {
    element: HTMLElement;
    lngLat: [number, number] = [0, 0];
    constructor({ element }: { element: HTMLElement }) {
      this.element = element;
    }
    setLngLat(lngLat: [number, number]) {
      this.lngLat = lngLat;
      this.element.dataset.at = lngLat.join(",");
      return this;
    }
    addTo(map: FakeMap) {
      map.options.container.appendChild(this.element);
      return this;
    }
    remove() {
      this.element.remove();
    }
  }
  class FakeNavigationControl {
    constructor(public options: unknown) {}
  }
  return { state, FakeMap, FakeMarker, FakeNavigationControl };
});

vi.mock("maplibre-gl", () => ({
  Map: fake.FakeMap,
  Marker: fake.FakeMarker,
  NavigationControl: fake.FakeNavigationControl,
  setWorkerUrl: (url: string) => {
    fake.state.workerUrl = url;
  },
}));

import MapPage from "@/app/map/page";
import HomePage from "@/app/page";
import { CellarMap } from "@/components/CellarMap";
import { addBottle, closeDb, createWine, getDb, updateBottle } from "@/lib/db";
import { SAMPLE_BOTTLES, bottle } from "./map/sample";

const mapRegion = () => screen.getByRole("region", { name: "Map of where the wines come from" });
const marks = () => within(mapRegion()).queryAllByRole("button");
const markTexts = () => marks().map((mark) => `${mark.getAttribute("aria-label")} = ${mark.textContent}`);
const theMap = () => fake.state.maps[fake.state.maps.length - 1];
/** Waits for the map to be drawn and its marks to be on it. */
const drawn = () => waitFor(() => expect(marks().length).toBeGreaterThan(0));
const placesList = () => screen.getByRole("region", { name: "Places" });
/** Taps down the Places list, one rung at a time. */
const browseTo = (...rungs: string[]) => {
  for (const rung of rungs) fireEvent.click(within(placesList()).getByRole("button", { name: new RegExp(`^${rung} ?\\d+ bottles?`) }));
};
const zoomTo = (zoom: number) => act(() => theMap().zoomTo(zoom));

beforeEach(() => {
  fake.state.maps = [];
  fake.state.fail = false;
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("the map", () => {
  it("draws OpenStreetMap tiles with their attribution, and needs no key", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    const { style, attributionControl, bounds, maxZoom, dragRotate } = theMap().options as unknown as {
      style: { sources: Record<string, { type: string; tiles: string[]; attribution: string }>; layers: { type: string }[] };
      attributionControl: unknown;
      bounds: unknown;
      maxZoom: number;
      dragRotate: boolean;
    };
    expect(style.sources.osm.type).toBe("raster");
    expect(style.sources.osm.tiles).toEqual(["https://tile.openstreetmap.org/{z}/{x}/{y}.png"]);
    expect(style.sources.osm.attribution).toContain("OpenStreetMap");
    expect(style.sources.osm.attribution).toContain("https://www.openstreetmap.org/copyright");
    expect(JSON.stringify(style)).not.toMatch(/key=|token/i);
    expect(style.layers.map((layer) => layer.type)).toEqual(["raster"]);
    // The credit is never folded away.
    expect(attributionControl).toEqual({ compact: false });
    // It opens on the box that holds the cellar's pins.
    expect(bounds).toEqual([
      [7.94, -34.53],
      [138.95, 44.73],
    ]);
    expect(maxZoom).toBe(11);
    expect(dragRotate).toBe(false);
    // The library's worker comes from this app, not from a CDN.
    expect(fake.state.workerUrl).toContain("maplibre-gl-worker");
    expect(fake.state.workerUrl).not.toMatch(/unpkg|jsdelivr|cdn/);
  });

  it("opens on one place when the cellar has one, and on the world when it has none", async () => {
    const california = SAMPLE_BOTTLES.map((b) => ({ ...b, lat: 37, lng: -120, area: "California" }));
    render(<CellarMap bottles={california} />);
    await drawn();
    expect(theMap().options).toMatchObject({ center: [-120, 37], zoom: 6 });
    expect(theMap().options).not.toHaveProperty("bounds");
  });

  it("opens on the world when nothing has a place", async () => {
    const nowhere = SAMPLE_BOTTLES.map((b) => ({ ...b, lat: null, lng: null }));
    render(<CellarMap bottles={nowhere} />);
    await waitFor(() => expect(fake.state.maps.length).toBe(1));
    expect(theMap().options).toMatchObject({ center: [8, 30], zoom: 0.8 });
  });

  it("fits the pins again when its tiles load, until a person moves it", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    const box = [
      [7.94, -34.53],
      [138.95, 44.73],
    ];
    act(() => theMap().fire("load"));
    expect(theMap().fitBounds).toHaveBeenLastCalledWith(box, { padding: 56, maxZoom: 6, duration: 0 });

    theMap().fitBounds.mockClear();
    act(() => theMap().fire("movestart", { originalEvent: new Event("touchstart") }));
    act(() => theMap().fire("load"));
    expect(theMap().fitBounds).not.toHaveBeenCalled();
  });

  it("is not stopped from fitting by a move the app makes itself", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    act(() => theMap().fire("movestart", {}));
    act(() => theMap().fire("load"));
    expect(theMap().fitBounds).toHaveBeenCalledTimes(1);
  });

  it("puts a mark on each place with its bottle count, merged where they would overlap", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    // The map opens far out: Barolo and Barbaresco are one mark.
    expect(markTexts()).toEqual(["2 places: 5 bottles = 5", "Barossa Valley: 1 bottle of 1 wine = 1"]);
    expect(marks()[0].dataset.at).toBe("7.94,44.61");
    expect(screen.getByRole("status")).toHaveTextContent("6 bottles from 3 places in the cellar");

    await zoomTo(9);
    expect(markTexts()).toEqual([
      "Barolo: 3 bottles of 2 wines = 3",
      "Barbaresco: 2 bottles of 1 wine = 2",
      "Barossa Valley: 1 bottle of 1 wine = 1",
    ]);
    for (const mark of marks()) expect(mark).toHaveClass("h-11", "min-w-11");
  });

  it("zooms in on a merged mark, and lists the wines of a place when its mark is tapped", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    fireEvent.click(marks()[0]);
    expect(theMap().fitBounds).toHaveBeenCalledWith(
      [
        [7.94, 44.61],
        [8.08, 44.73],
      ],
      expect.objectContaining({ maxZoom: 11 }),
    );
    expect(screen.queryByRole("heading", { name: "Barolo" })).not.toBeInTheDocument();

    await zoomTo(9);
    fireEvent.click(within(mapRegion()).getByRole("button", { name: "Barolo: 3 bottles of 2 wines" }));
    const place = screen.getByRole("region", { name: "Barolo" });
    expect(place).toHaveTextContent("3 bottles of 2 wines");
    const links = within(place).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/wines/1", "/wines/2"]);
    expect(links[0]).toHaveTextContent("Cascina Ventolera");
    expect(links[0]).toHaveTextContent("Barolo 2016");
    expect(links[0]).toHaveTextContent("2 bottles");
    expect(links[1]).toHaveTextContent("1 bottle");
    for (const link of links) expect(link).toHaveClass("min-h-11");
    // The chosen mark says so, and is Burgundy; the others stay Sky.
    const chosen = within(mapRegion()).getByRole("button", { name: "Barolo: 3 bottles of 2 wines" });
    expect(chosen).toHaveAttribute("aria-pressed", "true");
    expect(chosen).toHaveClass("bg-burgundy");
    expect(within(mapRegion()).getByRole("button", { name: /^Barbaresco/ })).toHaveClass("bg-sky");
  });

  it("switches between the cellar and everything ever logged, and keeps the choice in the address", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    const cellar = screen.getByRole("button", { name: "In the cellar" });
    const everything = screen.getByRole("button", { name: "Everything logged" });
    expect(cellar).toHaveAttribute("aria-pressed", "true");
    expect(everything).toHaveAttribute("aria-pressed", "false");
    expect(within(placesList()).queryByRole("button", { name: /^France/ })).not.toBeInTheDocument();

    fireEvent.click(everything);
    expect(everything).toHaveAttribute("aria-pressed", "true");
    expect(window.location.search).toBe("?show=all");
    expect(screen.getByRole("status")).toHaveTextContent("9 bottles from 4 places, in the cellar and opened");
    // The drunk Sancerre is on the map now, and the map moves to hold everything.
    expect(within(placesList()).getByRole("button", { name: /^France ?1 bottle/ })).toBeInTheDocument();
    expect(markTexts()).toEqual(["3 places: 7 bottles = 7", "Barossa Valley: 2 bottles of 1 wine = 2"]);
    expect(theMap().fitBounds).toHaveBeenLastCalledWith(
      [
        [2.84, -34.53],
        [138.95, 47.33],
      ],
      expect.anything(),
    );

    fireEvent.click(cellar);
    expect(window.location.search).toBe("");
    expect(screen.getByRole("status")).toHaveTextContent("6 bottles from 3 places in the cellar");
  });

  it("opens with what its address asks for", async () => {
    window.history.replaceState(null, "", "/map?show=all");
    render(<CellarMap bottles={SAMPLE_BOTTLES} initialScope="all" />);
    await drawn();
    expect(screen.getByRole("button", { name: "Everything logged" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("9 bottles from 4 places");
  });

  it("lists the places under the map, and choosing one shows its wines and moves the map there", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    const texts = () => within(placesList()).getAllByRole("button").map((button) => button.textContent);
    // The countries first, each with its bottles; the rest is a tap away, rung by rung.
    expect(texts()).toEqual(["Australia1 bottle›", "Italy5 bottles›"]);
    for (const button of within(placesList()).getAllByRole("button")) expect(button).toHaveClass("min-h-11");

    browseTo("Italy");
    expect(texts()).toEqual(["All places", "Piedmont5 bottles›"]);
    // Browsing to a place moves the map to hold the marks under it.
    expect(theMap().fitBounds).toHaveBeenLastCalledWith(
      [
        [7.94, 44.61],
        [8.08, 44.73],
      ],
      expect.anything(),
    );
    browseTo("Piedmont", "Langhe");
    expect(within(placesList()).getByRole("navigation")).toHaveTextContent("All places›Italy›Piedmont›Langhe");
    expect(texts()).toEqual(["All places", "Italy", "Piedmont", "Barbaresco2 bottles", "Barolo3 bottles"]);

    const barolo = within(placesList()).getByRole("button", { name: /^Barolo/ });
    fireEvent.click(barolo);
    expect(barolo).toHaveAttribute("aria-pressed", "true");
    expect(theMap().easeTo).toHaveBeenLastCalledWith({ center: [7.94, 44.61], zoom: 6 });
    expect(within(screen.getByRole("region", { name: "Barolo" })).getAllByRole("link")).toHaveLength(2);

    fireEvent.click(within(placesList()).getByRole("button", { name: "All places" }));
    expect(texts()).toEqual(["Australia1 bottle›", "Italy5 bottles›"]);
  });

  it("offers the bottles that name nothing narrower than a place on a row of their own", async () => {
    const bottles = [
      bottle({ wineId: 1, producer: "Coastline", region: "California", country: "United States", lat: 37, lng: -120 }),
      bottle({ wineId: 2, producer: "Fog Line", appellation: "Sta. Rita Hills", country: "United States", lat: 34.65, lng: -120.25 }),
    ];
    render(<CellarMap bottles={bottles} />);
    await drawn();
    browseTo("United States", "California");
    const texts = within(placesList()).getAllByRole("button").map((button) => button.textContent);
    expect(texts).toEqual(["All places", "United States", "Just California1 bottle", "Central Coast1 bottle›"]);
    fireEvent.click(within(placesList()).getByRole("button", { name: /^Just California/ }));
    expect(within(screen.getByRole("region", { name: "California" })).getByRole("link")).toHaveTextContent("Coastline");
  });

  it("says which wines are not on the map, with a way to each", async () => {
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    const unplaced = screen.getByRole("region", { name: "Not on the map yet" });
    expect(unplaced).toHaveTextContent("1 bottle of 1 wine.");
    expect(within(unplaced).getByRole("link")).toHaveAttribute("href", "/wines/6");
    expect(within(unplaced).getByRole("link")).toHaveTextContent("Bodega Sin Lugar");
  });

  it("drops a place that is chosen when it is no longer shown", async () => {
    window.history.replaceState(null, "", "/map?show=all");
    render(<CellarMap bottles={SAMPLE_BOTTLES} initialScope="all" />);
    await drawn();
    browseTo("France", "Loire Valley", "Centre-Loire", "Sancerre");
    expect(screen.getByRole("region", { name: "Sancerre" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "In the cellar" }));
    expect(screen.queryByRole("region", { name: "Sancerre" })).not.toBeInTheDocument();
  });

  it("says so when there is nothing to put on the map", async () => {
    render(<CellarMap bottles={[]} />);
    await waitFor(() => expect(fake.state.maps).toHaveLength(1));
    expect(screen.getByRole("status")).toHaveTextContent("Nothing in the cellar to put on the map.");
    expect(marks()).toEqual([]);
    expect(screen.queryByRole("region", { name: "Places" })).not.toBeInTheDocument();
    // With no pins it opens on the world.
    expect(theMap().options.bounds).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Everything logged" }));
    expect(screen.getByRole("status")).toHaveTextContent("No bottles logged yet.");
  });

  it("still lists the places when the map cannot be drawn", async () => {
    fake.state.fail = true;
    render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    expect(await screen.findByText(/The map could not be drawn on this device/)).toBeInTheDocument();
    browseTo("Italy", "Piedmont", "Langhe", "Barolo");
    expect(within(screen.getByRole("region", { name: "Barolo" })).getAllByRole("link")).toHaveLength(2);
  });

  it("takes the map down when the screen is left", async () => {
    const { unmount } = render(<CellarMap bottles={SAMPLE_BOTTLES} />);
    await drawn();
    const map = theMap();
    unmount();
    expect(map.removed).toBe(true);
  });
});

describe("the map page and the way to it", () => {
  let dataDir: string;
  const previousDataDir = process.env.DATA_DIR;
  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-map-page-"));
    process.env.DATA_DIR = dataDir;
  });
  afterEach(() => {
    closeDb();
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  /** Original sample data: one placed wine with a bottle kept and one drunk. */
  function fill() {
    const db = getDb();
    const wine = createWine(db, { producer: "Hollow Oak Cellars", name: "Estate Syrah", vintage: 2021, appellation: "Walla Walla Valley", country: "United States", lat: 46.06, lng: -118.34 });
    addBottle(db, { wineId: wine.id });
    const drunk = addBottle(db, { wineId: wine.id });
    updateBottle(db, drunk.id, { status: "consumed", consumedAt: "2026-11-20T12:00:00.000Z" });
    return wine;
  }

  it("shows the cellar from the database, leaving the way back to the top bar", async () => {
    const wine = fill();
    render(await MapPage({}));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("The map");
    expect(screen.queryByRole("link", { name: "Back to the cellar" })).toBeNull();
    await drawn();
    expect(markTexts()).toEqual(["Walla Walla Valley: 1 bottle of 1 wine = 1"]);
    fireEvent.click(marks()[0]);
    expect(within(screen.getByRole("region", { name: "Walla Walla Valley" })).getByRole("link")).toHaveAttribute("href", `/wines/${wine.id}`);
  });

  it("opens with everything when its address says so", async () => {
    fill();
    window.history.replaceState(null, "", "/map?show=all");
    render(await MapPage({ searchParams: Promise.resolve({ show: "all" }) }));
    await drawn();
    expect(markTexts()).toEqual(["Walla Walla Valley: 2 bottles of 1 wine = 2"]);
  });

  it("is one tap from the cellar home", async () => {
    fill();
    render(await HomePage({}));
    const link = screen.getByRole("link", { name: "The map" });
    expect(link).toHaveAttribute("href", "/map");
    expect(link).toHaveClass("min-h-11");
  });
});
