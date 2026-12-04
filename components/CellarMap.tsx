"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { Map as MapLibreMap, MapOptions, Marker } from "maplibre-gl";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_MAP_SCOPE,
  type MapBottle,
  type MapPin,
  type MapScope,
  type MapView,
  type PinGroup,
  type PinWine,
  countOf,
  groupLabel,
  groupPins,
  mapPins,
  mapScopeQuery,
  mapView,
  PLACE_ZOOM,
  parseMapScope,
  pinBounds,
  pinsUnder,
  placeOfBottle,
} from "@/lib/map/pins";
import { findNode, pathStartsWith, placeTree } from "@/lib/origins/ladder";

type CellarMapProps = {
  /** Every bottle ever logged, in the cellar or drunk. */
  bottles: MapBottle[];
  /** What the page address asks to show, for the first render on the server. */
  initialScope?: MapScope;
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";

/** OpenStreetMap's own tiles: no key, and the attribution they ask for. */
const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** A pin stands for an appellation or a region, not a vineyard, so the map stops before street level. */
const MAX_ZOOM = 11;
const WORLD = { center: [8, 30] as [number, number], zoom: 0.8 };

/** The camera options that open the map on a view. */
function openingCamera(view: MapView): Pick<MapOptions, "center" | "zoom" | "bounds" | "fitBoundsOptions"> {
  if (view.kind === "world") return WORLD;
  if (view.kind === "place") return { center: view.center, zoom: view.zoom };
  return { bounds: view.bounds, fitBoundsOptions: { padding: view.padding, maxZoom: view.maxZoom } };
}

/** Moves a drawn map to a view; `animate` false jumps straight there. */
function showView(map: MapLibreMap, view: MapView, animate: boolean) {
  const duration = animate ? undefined : 0;
  if (view.kind === "box") map.fitBounds(view.bounds, { padding: view.padding, maxZoom: view.maxZoom, duration });
  else if (view.kind === "place") map.easeTo({ center: view.center, zoom: view.zoom, duration });
  else map.easeTo({ ...WORLD, duration });
}

// Sky is the map accent and Burgundy the selected mark (DESIGN.md). 44px across, as every tap target.
const MARK =
  "flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border-2 border-white px-2 text-base font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";

const SCOPE_WORDS: Record<MapScope, string> = { cellar: "In the cellar", all: "Everything logged" };

/** A wine opens on its own page. */
const wineAddress = (wine: PinWine) => `/wines/${wine.wineId}`;

function WineLinks({ wines }: { wines: PinWine[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {wines.map((wine) => (
        <li key={wine.wineId}>
          <Link
            href={wineAddress(wine)}
            className={`flex min-h-11 items-center justify-between gap-3 rounded-card border border-mist bg-white px-3 py-2 text-left active:bg-mist/30 ${FOCUS}`}
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-base font-semibold text-ink">{wine.producer}</span>
              <span className="text-base text-ink">
                {wine.name} {wine.vintage ?? "NV"}
              </span>
            </span>
            <span className="shrink-0 text-sm text-ink/80">{countOf(wine.bottles, "bottle")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A bottle the map can draw: its wine has a point. */
const isPlaced = (bottle: MapBottle) =>
  bottle.lat !== null && bottle.lng !== null && Number.isFinite(bottle.lat) && Number.isFinite(bottle.lng);

/** One place in the Places list: a narrower list behind it (`more`), or its wines when tapped. */
function PlaceRow({
  name,
  bottles,
  more = false,
  pressed,
  onClick,
}: {
  name: string;
  bottles: number;
  more?: boolean;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={more ? undefined : pressed}
      onClick={onClick}
      className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-card border bg-white px-3 py-2 text-left active:bg-mist/30 ${FOCUS} ${
        pressed ? "border-sky" : "border-mist"
      }`}
    >
      <span className="min-w-0 truncate text-base text-ink">{name}</span>
      <span className="flex shrink-0 items-center gap-2 text-sm text-ink/80">
        {countOf(bottles, "bottle")}
        {more && (
          <span aria-hidden="true" className="text-ink/60">
            ›
          </span>
        )}
      </span>
    </button>
  );
}

function summary(scope: MapScope, pins: MapPin[], unplacedBottles: number): string {
  const bottles = pins.reduce((sum, pin) => sum + pin.bottles, 0);
  if (bottles === 0 && unplacedBottles === 0) {
    return scope === "cellar" ? "Nothing in the cellar to put on the map." : "No bottles logged yet.";
  }
  if (bottles === 0) return "None of these bottles has a place on the map yet.";
  const counted = `${countOf(bottles, "bottle")} from ${countOf(pins.length, "place")}`;
  return scope === "cellar" ? `${counted} in the cellar` : `${counted}, in the cellar and opened`;
}

/**
 * The map: a mark for each place the wines come from, with its bottle count.
 * Tapping a mark lists its wines below the map, and each opens its wine page.
 * A switch shows the cellar as it is now or everything ever logged. The places
 * are also listed under the map, so nothing depends on the map being drawn.
 */
export function CellarMap({ bottles, initialScope = DEFAULT_MAP_SCOPE }: CellarMapProps) {
  // On the phone the page address wins over what the server was given, as on the cellar home.
  const [scope, setScope] = useState<MapScope>(() =>
    typeof window === "undefined"
      ? initialScope
      : parseMapScope(Object.fromEntries(new URLSearchParams(window.location.search))),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(WORLD.zoom);
  const [drawn, setDrawn] = useState<"waiting" | "ready" | "failed">("waiting");

  const container = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: MapLibreMap; Marker: typeof Marker } | null>(null);

  const { pins, unplaced } = useMemo(() => mapPins(bottles, scope), [bottles, scope]);
  const groups = useMemo(() => groupPins(pins, zoom), [pins, zoom]);
  const selected = pins.find((pin) => pin.id === selectedId) ?? null;

  // The Places list is browsed one rung at a time, from the countries down.
  const [browse, setBrowse] = useState<string[]>([]);
  const places = useMemo(
    () =>
      placeTree(
        (scope === "all" ? bottles : bottles.filter((bottle) => bottle.inCellar))
          .filter((bottle) => isPlaced(bottle))
          .map((bottle) => ({ path: placeOfBottle(bottle), count: 1 })),
      ),
    [bottles, scope],
  );
  const browseNode = browse.length > 0 ? findNode(places, browse) : null;
  /** The pin of a place: the one its bottles sit at (the biggest), or for `exact`, only bottles that name nothing narrower. */
  const pinFor = (path: readonly string[], exact: boolean): MapPin | null =>
    pins.find((pin) =>
      pin.places.some((place) => (exact ? place.length === path.length : true) && pathStartsWith(place, path)),
    ) ?? null;

  // Keep the choice in the page address, so coming back from a wine finds the map as it was left.
  const query = mapScopeQuery(scope);
  useEffect(() => {
    if (window.location.search !== query) window.history.replaceState(null, "", query || window.location.pathname);
  }, [query]);

  // Draw the map once. The library is loaded only here, in the browser.
  const firstPins = useRef(pins);
  // Until a person moves the map, it keeps holding the pins: when its tiles first load and if its box changes size.
  const moved = useRef(false);
  useEffect(() => {
    let left = false;
    let made: MapLibreMap | undefined;
    let watcher: ResizeObserver | undefined;
    import("maplibre-gl")
      .then((maplibre) => {
        if (left || !container.current) return;
        // The library's worker is a file of its own; serve it from this app, not a CDN.
        maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
        const opening = mapView(firstPins.current);
        made = new maplibre.Map({
          container: container.current,
          style: {
            version: 8,
            sources: { osm: { type: "raster", tiles: [OSM_TILES], tileSize: 256, maxzoom: 19, attribution: OSM_ATTRIBUTION } },
            layers: [{ id: "osm", type: "raster", source: "osm" }],
          },
          ...openingCamera(opening),
          maxZoom: MAX_ZOOM,
          dragRotate: false,
          pitchWithRotate: false,
          // Always open, so the credit OpenStreetMap asks for is never folded away.
          attributionControl: { compact: false },
        });
        made.touchZoomRotate.disableRotation();
        made.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        const drawnMap = made;
        const holdPins = () => {
          if (!moved.current) showView(drawnMap, opening, false);
        };
        drawnMap.on("load", holdPins);
        // A move with an `originalEvent` is a finger, a mouse or a key, not the app.
        drawnMap.on("movestart", (event: { originalEvent?: unknown }) => {
          if (event.originalEvent) moved.current = true;
        });
        drawnMap.on("zoomend", () => setZoom(drawnMap.getZoom()));
        if (typeof ResizeObserver !== "undefined") {
          watcher = new ResizeObserver(() => {
            drawnMap.resize();
            holdPins();
          });
          watcher.observe(container.current);
        }
        map.current = { map: drawnMap, Marker: maplibre.Marker };
        setZoom(drawnMap.getZoom());
        setDrawn("ready");
      })
      .catch(() => {
        // No WebGL, or the library did not load: the places are still listed below.
        if (!left) setDrawn("failed");
      });
    return () => {
      left = true;
      watcher?.disconnect();
      map.current = null;
      made?.remove();
    };
  }, []);

  // Switching what is shown moves the map to hold all of it.
  const fitted = useRef(scope);
  useEffect(() => {
    if (drawn !== "ready" || fitted.current === scope) return;
    fitted.current = scope;
    moved.current = true;
    if (map.current) showView(map.current.map, mapView(pins), true);
  }, [drawn, scope, pins]);

  const openGroup = (group: PinGroup) => {
    const [biggest] = group.pins;
    // Places that stay on top of each other however far in the map goes: show the biggest.
    if (group.pins.length === 1 || groupPins(group.pins, MAX_ZOOM).length === 1) {
      setSelectedId(biggest.id);
      return;
    }
    setSelectedId(null);
    moved.current = true;
    const bounds = pinBounds(group.pins);
    if (bounds) map.current?.map.fitBounds(bounds, { padding: 72, maxZoom: MAX_ZOOM });
  };
  const open = useRef(openGroup);
  useEffect(() => {
    open.current = openGroup;
  });

  // The marks are plain buttons the map keeps in place: each can be tapped, tabbed to and read aloud.
  useEffect(() => {
    const current = map.current;
    if (drawn !== "ready" || !current) return;
    const marks = groups.map((group) => {
      const button = document.createElement("button");
      const chosen = group.pins.some((pin) => pin.id === selectedId);
      button.type = "button";
      button.className = `${MARK} ${chosen ? "bg-burgundy" : "bg-sky"}`;
      button.textContent = String(group.bottles);
      button.setAttribute("aria-label", groupLabel(group));
      if (group.pins.length === 1) button.setAttribute("aria-pressed", String(chosen));
      button.addEventListener("click", () => open.current(group));
      return new current.Marker({ element: button }).setLngLat([group.lng, group.lat]).addTo(current.map);
    });
    return () => marks.forEach((mark) => mark.remove());
  }, [drawn, groups, selectedId]);

  const choose = (pin: MapPin) => {
    setSelectedId(pin.id);
    moved.current = true;
    const current = map.current?.map;
    current?.easeTo({ center: [pin.lng, pin.lat], zoom: Math.max(current.getZoom(), PLACE_ZOOM) });
  };

  // Browsing to a place moves the map to hold the marks under it; back to all places holds them all.
  const goTo = (path: string[]) => {
    setBrowse(path);
    setSelectedId(null);
    moved.current = true;
    const under = path.length > 0 ? pinsUnder(pins, path) : pins;
    if (map.current && under.length > 0) showView(map.current.map, mapView(under), true);
  };

  return (
    <div className="flex w-full flex-col gap-4 text-left">
      <div role="group" aria-label="Show" className="grid grid-cols-2 gap-2">
        {(["cellar", "all"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={scope === option}
            onClick={() => setScope(option)}
            className={`min-h-11 rounded-card border px-3 text-sm font-semibold ${FOCUS} ${
              scope === option ? "border-sky bg-sky text-white" : "border-mist bg-white text-ink"
            }`}
          >
            {SCOPE_WORDS[option]}
          </button>
        ))}
      </div>

      <p role="status" className="text-sm text-ink/80">
        {summary(scope, pins, unplaced.bottles)}
      </p>

      {drawn === "failed" ? (
        <p className="rounded-card border border-mist bg-white p-3 text-sm text-ink">
          The map could not be drawn on this device. The places are listed below.
        </p>
      ) : (
        <div
          ref={container}
          role="region"
          aria-label="Map of where the wines come from"
          className="h-[50dvh] min-h-72 w-full overflow-hidden rounded-card border border-mist bg-mist/40"
        />
      )}

      {selected && (
        <section aria-labelledby="map-place" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="map-place" className="text-lg font-semibold text-burgundy">
              {selected.name}
            </h2>
            <span className="shrink-0 text-sm text-ink/80">
              {countOf(selected.bottles, "bottle")} of {countOf(selected.wines.length, "wine")}
            </span>
          </div>
          <WineLinks wines={selected.wines} />
        </section>
      )}

      {pins.length > 0 && (
        <section aria-labelledby="map-places" className="flex flex-col gap-2">
          <h2 id="map-places" className="text-lg font-semibold text-burgundy">
            Places
          </h2>
          {browse.length > 0 && (
            <nav aria-label="Where you are in the places" className="flex flex-wrap items-center gap-x-1 text-sm">
              <button type="button" onClick={() => goTo([])} className={`min-h-11 px-1 text-sky underline underline-offset-2 ${FOCUS}`}>
                All places
              </button>
              {browseNode?.path.map((rung, index, path) => (
                <span key={`${index}-${rung}`} className="flex items-center gap-1">
                  <span aria-hidden="true" className="text-ink/60">
                    ›
                  </span>
                  {index === path.length - 1 ? (
                    <span aria-current="location" className="min-h-11 content-center px-1 font-semibold text-ink">
                      {rung}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => goTo(path.slice(0, index + 1))}
                      className={`min-h-11 px-1 text-sky underline underline-offset-2 ${FOCUS}`}
                    >
                      {rung}
                    </button>
                  )}
                </span>
              ))}
            </nav>
          )}
          <ul className="flex flex-col gap-2">
            {browseNode && browseNode.own > 0 && browseNode.children.length > 0 && (
              <li>
                <PlaceRow
                  name={`Just ${browseNode.name}`}
                  bottles={browseNode.own}
                  pressed={pinFor(browseNode.path, true)?.id === selected?.id && selected !== null}
                  onClick={() => {
                    const pin = pinFor(browseNode.path, true);
                    if (pin) choose(pin);
                  }}
                />
              </li>
            )}
            {(browseNode ? browseNode.children : places).map((node) => {
              const pin = node.children.length === 0 ? pinFor(node.path, false) : null;
              return (
                <li key={node.path.join("|")}>
                  <PlaceRow
                    name={node.name}
                    bottles={node.count}
                    more={node.children.length > 0}
                    pressed={pin !== null && pin.id === selected?.id}
                    onClick={() => (node.children.length > 0 ? goTo(node.path) : pin && choose(pin))}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {unplaced.bottles > 0 && (
        <section aria-labelledby="map-unplaced" className="flex flex-col gap-2">
          <h2 id="map-unplaced" className="text-lg font-semibold text-burgundy">
            Not on the map yet
          </h2>
          <p className="text-sm text-ink/80">
            {countOf(unplaced.bottles, "bottle")} of {countOf(unplaced.wines.length, "wine")}. Cloud Wine does not know
            where {unplaced.wines.length === 1 ? "this wine is" : "these wines are"} from yet. Adding an appellation or a
            region to a wine puts it on the map.
          </p>
          <WineLinks wines={unplaced.wines} />
        </section>
      )}
    </div>
  );
}
