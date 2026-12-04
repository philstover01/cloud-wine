"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { WINE_COLOURS, type WineColour } from "@/lib/ai/types";
import { cellarPlaces, countOf } from "@/lib/cellar/list";
import {
  DEFAULT_LOG_SORT,
  type LogBottle,
  type LogFilters,
  type LogLine,
  type LogSort,
  type LogView,
  LOG_SORTS,
  NO_LOG_FILTERS,
  filterLog,
  hasLogFilters,
  logLines,
  logTotals,
  logViewQuery,
  parseLogView,
  sortLog,
} from "@/lib/log/log";

type LogProps = {
  /** Every bottle ever logged, in the cellar or drunk. */
  bottles: LogBottle[];
  /** The filters and order in the page address, for the first render on the server. */
  initialView?: LogView;
};

const COLOUR_NAMES: Record<WineColour, string> = { red: "Red", white: "White", rose: "Rosé", orange: "Orange" };

const SORT_NAMES: Record<LogSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  drunk: "Last opened first",
  producer: "Producer, A to Z",
  "vintage-old": "Oldest vintage first",
  "vintage-young": "Youngest vintage first",
  rating: "Best rated first",
  place: "Place, A to Z",
};

const NO_VIEW: LogView = { filters: NO_LOG_FILTERS, sort: DEFAULT_LOG_SORT };

const SELECT =
  "min-h-11 w-full min-w-0 rounded-card border border-mist bg-white px-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const QUIET_BUTTON = `flex min-h-12 flex-1 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy active:bg-mist/40 ${FOCUS}`;

const stars = (rating: number) => "★".repeat(rating) + "☆".repeat(5 - rating);

/** "Barolo · Piedmont · Italy", leaving out what is not known or repeats. */
function placeOf(line: LogLine): string {
  const parts: string[] = [];
  for (const part of [line.appellation, line.region, line.country]) {
    const text = part?.trim();
    if (text && !parts.some((seen) => seen.toLowerCase() === text.toLowerCase())) parts.push(text);
  }
  return parts.join(" · ");
}

// A country or region as a <select> value.
const placeValue = (country: string, region: string) => (country === "" && region === "" ? "" : JSON.stringify([country, region]));
function readPlace(value: string): Pick<LogFilters, "country" | "region"> {
  if (value === "") return { country: "", region: "" };
  const [country, region] = JSON.parse(value) as [string, string];
  return { country, region };
}

function LogRow({ line }: { line: LogLine }) {
  const place = placeOf(line);
  return (
    <li>
      <Link
        href={`/wines/${line.wineId}`}
        className={`flex flex-col rounded-card border border-mist bg-white p-3 text-left active:bg-mist/30 ${FOCUS}`}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-base font-semibold text-ink">{line.producer}</span>
          <span className="shrink-0 text-sm text-ink/80">{line.inCellar ? "In the cellar" : "Opened"}</span>
        </span>
        <span className="text-base text-ink">
          {line.name} {line.vintage ?? "NV"}
        </span>
        {place && <span className="truncate text-sm text-ink/70">{place}</span>}
        <span className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-ink tabular-nums">
          {line.inCellar ? (
            <>
              {line.bottles > 1 && <span className="font-medium">{countOf(line.bottles, "bottle")}</span>}
              {line.addedDay && <span>Added {line.addedDay}</span>}
            </>
          ) : (
            <>
              <span>{line.drunkDay ? `Opened ${line.drunkDay}` : "Opened"}</span>
              {line.rating !== null && (
                <span>
                  <span aria-hidden="true" className="text-burgundy">
                    {stars(line.rating)}
                  </span>
                  <span className="sr-only">Rated {line.rating} out of 5</span>
                </span>
              )}
              {line.addedDay && <span className="text-ink/70">Added {line.addedDay}</span>}
            </>
          )}
        </span>
        {line.event && <span className="mt-1 text-sm break-words text-ink">At {line.event.name}</span>}
        {line.note && <span className="mt-1 line-clamp-2 text-sm break-words text-ink/80">{line.note}</span>}
      </Link>
    </li>
  );
}

/**
 * The full log: every bottle ever logged, in the cellar or drunk, with where
 * the wine is from, its vintage, the days it was added and drunk, and its
 * rating. It can be searched, narrowed and put in another order, and the whole
 * of it saved as a file.
 */
export function Log({ bottles, initialView = NO_VIEW }: LogProps) {
  // As on the cellar list: on the phone the page address wins over what the server was given.
  const [view, setView] = useState<LogView>(() =>
    typeof window === "undefined" ? initialView : parseLogView(Object.fromEntries(new URLSearchParams(window.location.search))),
  );
  const { filters, sort } = view;
  const change = (changes: Partial<LogFilters>) => setView((previous) => ({ ...previous, filters: { ...previous.filters, ...changes } }));

  const places = useMemo(() => cellarPlaces(bottles), [bottles]);
  const colours = useMemo(() => WINE_COLOURS.filter((colour) => bottles.some((bottle) => bottle.colour === colour)), [bottles]);
  const matching = useMemo(() => filterLog(bottles, filters), [bottles, filters]);
  const lines = useMemo(() => logLines(sortLog(matching, sort)), [matching, sort]);
  const filtering = hasLogFilters(filters);
  const totals = logTotals(matching);

  // Keep the view in the page address, so coming back from a wine finds the log as it was left.
  const query = logViewQuery(view);
  useEffect(() => {
    if (window.location.search !== query) window.history.replaceState(null, "", query || window.location.pathname);
  }, [query]);

  if (bottles.length === 0) {
    return <p className="text-base text-ink/80">Nothing has been logged yet. Bottles appear here as soon as they are added.</p>;
  }

  return (
    <div className="flex w-full flex-col gap-5 text-left">
      <section aria-labelledby="keep-a-copy" className="flex flex-col gap-2">
        <h2 id="keep-a-copy" className="text-sm text-ink/80">
          Keep a copy of the whole log
        </h2>
        <div className="flex gap-2">
          <a href="/api/log/export?format=csv" download className={QUIET_BUTTON}>
            Export CSV
          </a>
          <a href="/api/log/export?format=json" download className={QUIET_BUTTON}>
            Export JSON
          </a>
        </div>
      </section>

      <section aria-label="Every bottle" className="flex flex-col gap-3">
        <form role="search" onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-2">
          <label className="flex flex-col">
            <span className="sr-only">Search the log</span>
            <input
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={filters.search}
              onChange={(event) => change({ search: event.target.value })}
              placeholder="Search by name, place, grape, note or event"
              className={`min-h-12 w-full rounded-card border border-mist bg-white px-3 text-base text-ink placeholder:text-ink/60 ${FOCUS}`}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="sr-only">In the cellar or opened</span>
              <select value={filters.show} onChange={(event) => change({ show: event.target.value as LogFilters["show"] })} className={SELECT}>
                <option value="">All bottles</option>
                <option value="cellar">In the cellar</option>
                <option value="drunk">Opened</option>
              </select>
            </label>
            <label>
              <span className="sr-only">Color</span>
              <select value={filters.colour} onChange={(event) => change({ colour: event.target.value as LogFilters["colour"] })} className={SELECT}>
                <option value="">Any color</option>
                {colours.map((colour) => (
                  <option key={colour} value={colour}>
                    {COLOUR_NAMES[colour]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Country or region</span>
              <select value={placeValue(filters.country, filters.region)} onChange={(event) => change(readPlace(event.target.value))} className={SELECT}>
                <option value="">Anywhere</option>
                {places.flatMap(({ country, regions }) => [
                  ...(country === ""
                    ? []
                    : [
                        <option key={placeValue(country, "")} value={placeValue(country, "")}>
                          {country}
                        </option>,
                      ]),
                  ...regions.map((region) => (
                    <option key={placeValue(country, region)} value={placeValue(country, region)}>
                      {country === "" ? region : ` ${region}`}
                    </option>
                  )),
                ])}
              </select>
            </label>
            <label>
              <span className="sr-only">Order</span>
              <select value={sort} onChange={(event) => setView((previous) => ({ ...previous, sort: event.target.value as LogSort }))} className={SELECT}>
                {LOG_SORTS.map((name) => (
                  <option key={name} value={name}>
                    {SORT_NAMES[name]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </form>

        <div className="flex min-h-11 items-center justify-between gap-3">
          <p role="status" className="text-sm text-ink/80 tabular-nums">
            {totals.bottles === 0
              ? "Nothing in the log matches."
              : `${countOf(totals.bottles, "bottle")} of ${countOf(totals.wines, "wine")}${filtering ? " match" : ""}: ${totals.inCellar} in the cellar, ${totals.drunk} opened`}
          </p>
          {filtering && (
            <button
              type="button"
              onClick={() => setView((previous) => ({ ...previous, filters: NO_LOG_FILTERS }))}
              className={`min-h-11 shrink-0 px-2 text-sm text-sky underline underline-offset-2 ${FOCUS}`}
            >
              Show everything
            </button>
          )}
        </div>

        <ul className="flex flex-col gap-2">
          {lines.map((line) => (
            <LogRow key={line.bottleId} line={line} />
          ))}
        </ul>
      </section>
    </div>
  );
}
