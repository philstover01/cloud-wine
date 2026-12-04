"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { NO_WINDOW_WORD, STATUS_WORDS, StatusChip, StatusDot } from "@/components/StatusChip";
import { type Confidence, type DrinkStatus, WINE_COLOURS, type WineColour } from "@/lib/ai/types";
import {
  type CellarFilters,
  type CellarWine,
  NO_FILTERS,
  URGENCY_ORDER,
  cellarFiltersQuery,
  cellarPlaces,
  cellarTotals,
  countOf,
  drinkSoon,
  filterCellar,
  groupByStatus,
  hasFilters,
  parseCellarFilters,
  windowLine,
} from "@/lib/cellar/list";
import { isUnderWay } from "@/lib/research/state";

type CellarProps = {
  /** Every wine with a bottle in the cellar, already in the order to show. */
  wines: CellarWine[];
  /** The calendar year the statuses were worked out for. */
  year: number;
  /** The filters in the page address, for the first render on the server. */
  initialFilters?: CellarFilters;
  /** How often to ask whether research has moved on, while any wine is waiting for it. For tests. */
  pollMs?: number;
};

const COLOUR_NAMES: Record<WineColour, string> = { red: "Red", white: "White", rose: "Rosé", orange: "Orange" };

// High / Medium / Low as a word with three, two or one filled dots. No colour coding (DESIGN.md).
const CONFIDENCE: Record<Confidence, { word: string; dots: string }> = {
  high: { word: "High", dots: "●●●" },
  medium: { word: "Medium", dots: "●●○" },
  low: { word: "Low", dots: "●○○" },
};

const SELECT =
  "min-h-11 w-full min-w-0 rounded-card border border-mist bg-white px-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";

/** A wine opens on its own page. */
const wineAddress = (wine: CellarWine) => `/wines/${wine.id}`;

const vintageOf = (wine: CellarWine) => wine.vintage ?? "NV";

// A country or region as a <select> value.
const placeValue = (country: string, region: string) => (country === "" && region === "" ? "" : JSON.stringify([country, region]));
function readPlace(value: string): Pick<CellarFilters, "country" | "region"> {
  if (value === "") return { country: "", region: "" };
  const [country, region] = JSON.parse(value) as [string, string];
  return { country, region };
}

/** The newest label photo of a wine, or a quiet bottle shape when it has none. */
export function LabelPhoto({ wine, className }: { wine: CellarWine; className: string }) {
  return (
    <span className={`block shrink-0 overflow-hidden rounded-lg bg-canvas ${className}`}>
      {wine.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={wine.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <svg aria-hidden="true" viewBox="0 0 24 32" className="h-full w-full p-3 text-mist" fill="currentColor">
          <path d="M10 2h4v7c0 1.5 3 2.5 3 6v13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V15c0-3.5 3-4.5 3-6z" />
        </svg>
      )}
    </span>
  );
}

function WineRow({ wine, year, onResearched }: { wine: CellarWine; year: number; onResearched: () => void }) {
  const line = windowLine(wine.status, wine.window, year);
  const [asking, setAsking] = useState(false);
  const [notAsked, setNotAsked] = useState(false);

  async function tryAgain() {
    setAsking(true);
    setNotAsked(false);
    try {
      const response = await fetch(`/api/wines/${wine.id}/research`, { method: "POST" });
      if (!response.ok) throw new Error();
      onResearched();
    } catch {
      setNotAsked(true);
    } finally {
      setAsking(false);
    }
  }

  // With no window to show yet, the research itself is the news.
  const waiting = isUnderWay(wine.research);
  const waitingWord = wine.research === "paused" ? "Research paused" : "Researching…";
  return (
    <li className="flex flex-col border-b border-mist last:border-b-0">
      {/* Two lines a row: who and what with the bottle count, then where it stands. */}
      <Link
        href={wineAddress(wine)}
        className={`flex min-h-14 items-center gap-2.5 px-2.5 py-2 text-left active:bg-mist/30 ${FOCUS}`}
      >
        <LabelPhoto wine={wine} className="h-11 w-8" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-base leading-5 text-ink">
              <span className="font-semibold">{wine.producer}</span> {wine.name} {vintageOf(wine)}
            </span>
            <span className="shrink-0 text-sm leading-5 text-ink/80 tabular-nums">{countOf(wine.bottles, "bottle")}</span>
          </span>
          <span className="flex min-w-0 items-center gap-2">
            {waiting && wine.status === null ? (
              <span data-research={wine.research} className="text-sm text-ink/80">
                {waitingWord}
              </span>
            ) : (
              <StatusChip status={wine.status} size="small" />
            )}
            {line && <span className="min-w-0 flex-1 truncate text-sm text-ink tabular-nums">{line.text}</span>}
            {waiting && wine.status !== null && (
              <span data-research={wine.research} className="shrink-0 text-sm text-ink/70">
                {waitingWord}
              </span>
            )}
            {line && wine.own[line.date] ? (
              <span className="ml-auto shrink-0 text-sm text-ink/70">your date</span>
            ) : (
              line &&
              wine.confidence && (
                <span className="ml-auto shrink-0 text-sm text-ink/70">
                  <span aria-hidden="true" className="text-xs">
                    {CONFIDENCE[wine.confidence].dots}
                  </span>{" "}
                  {CONFIDENCE[wine.confidence].word}
                  <span className="sr-only"> confidence</span>
                </span>
              )
            )}
          </span>
        </span>
      </Link>
      {wine.research === "failed" && (
        // Outside the link: a button inside a link cannot be pressed on its own.
        <div className="flex flex-wrap items-center justify-between gap-x-3 px-3">
          <p role="status" data-research="failed" className="text-sm text-ink">
            {notAsked ? "That did not go through." : "The research did not work."}
          </p>
          <button
            type="button"
            onClick={() => void tryAgain()}
            disabled={asking}
            className={`min-h-11 shrink-0 px-2 text-sm font-medium text-sky underline underline-offset-2 disabled:opacity-60 ${FOCUS}`}
          >
            {asking ? "Trying…" : "Try again"}
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * The cellar home: a "drink soon" strip, search, filters for colour, place and
 * status, and every wine in the cellar with its bottle count and status, most
 * urgent first.
 */
export function Cellar({ wines, year, initialFilters = NO_FILTERS, pollMs = 4000 }: CellarProps) {
  const router = useRouter();

  // While any wine is waiting for research, ask how far the queue has got and
  // read the list again each time a wine is finished, so "Researching…" turns
  // into a window (or a plain "did not work") without a reload.
  const researching = wines.some((wine) => isUnderWay(wine.research));
  useEffect(() => {
    if (!researching) return;
    let stopped = false;
    let finished: number | null = null;
    const ask = async () => {
      try {
        const response = await fetch("/api/research");
        const reply = (await response.json().catch(() => null)) as { researched?: unknown; failed?: unknown; waiting?: unknown } | null;
        if (stopped || !response.ok || typeof reply?.researched !== "number" || typeof reply.failed !== "number") return;
        const now = reply.researched + reply.failed;
        if ((finished !== null && now !== finished) || reply.waiting === 0) router.refresh();
        finished = now;
      } catch {
        // A dropped connection: ask again on the next round.
      }
    };
    const timer = setInterval(ask, pollMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [researching, pollMs, router]);

  // On the phone the page address wins over what the server was given: coming
  // back to the list can reuse an earlier render, and the address is what was
  // kept up to date (below).
  const [filters, setFilters] = useState<CellarFilters>(() =>
    typeof window === "undefined"
      ? initialFilters
      : parseCellarFilters(Object.fromEntries(new URLSearchParams(window.location.search))),
  );
  const change = (changes: Partial<CellarFilters>) => setFilters((previous) => ({ ...previous, ...changes }));

  const soon = useMemo(() => drinkSoon(wines), [wines]);
  const places = useMemo(() => cellarPlaces(wines), [wines]);
  const statuses = useMemo(() => URGENCY_ORDER.filter((status) => wines.some((wine) => wine.status === status)), [wines]);
  const colours = useMemo(() => WINE_COLOURS.filter((colour) => wines.some((wine) => wine.colour === colour)), [wines]);
  const shown = useMemo(() => filterCellar(wines, filters), [wines, filters]);
  const filtering = hasFilters(filters);
  const totals = cellarTotals(shown);
  const groups = useMemo(() => groupByStatus(shown), [shown]);

  // Keep the filters in the page address, so coming back from a wine finds the list as it was left.
  const query = cellarFiltersQuery(filters);
  useEffect(() => {
    if (window.location.search !== query) window.history.replaceState(null, "", query || window.location.pathname);
  }, [query]);

  return (
    <div className="flex w-full flex-col gap-3 text-left">
      {soon.length > 0 && !filtering && (
        <section aria-labelledby="drink-soon" className="flex flex-col gap-1.5">
          <h2 id="drink-soon" className="text-base font-semibold text-burgundy">
            Drink soon
          </h2>
          <ul className="-mx-3 flex snap-x gap-2 overflow-x-auto px-3 pb-1">
            {soon.map((wine) => (
              <li key={wine.id} className="w-44 shrink-0 snap-start">
                <Link
                  href={wineAddress(wine)}
                  className={`relative flex h-full items-center gap-2 rounded-card border border-mist bg-white p-2 active:bg-mist/30 ${FOCUS}`}
                >
                  <LabelPhoto wine={wine} className="h-11 w-8" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-sm leading-5 text-ink">
                      <span className="font-semibold">{wine.producer}</span>
                      <span className="sr-only"> {wine.name}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <StatusChip status={wine.status} size="small" />
                      <span className="text-sm text-ink/80 tabular-nums">{vintageOf(wine)}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="in-the-cellar" className="flex flex-col gap-2">
        <h2 id="in-the-cellar" className="sr-only">
          In the cellar
        </h2>

        <form role="search" onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-2">
          <label className="flex flex-col">
            <span className="sr-only">Search the cellar</span>
            <input
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              value={filters.search}
              onChange={(event) => change({ search: event.target.value })}
              placeholder="Search by name, place or grape"
              className={`min-h-11 w-full rounded-card border border-mist bg-white px-3 text-base text-ink placeholder:text-ink/60 ${FOCUS}`}
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label>
              <span className="sr-only">Color</span>
              <select
                value={filters.colour}
                onChange={(event) => change({ colour: event.target.value as CellarFilters["colour"] })}
                className={SELECT}
              >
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
              <select
                value={placeValue(filters.country, filters.region)}
                onChange={(event) => change(readPlace(event.target.value))}
                className={SELECT}
              >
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
                      {country === "" ? region : ` ${region}`}
                    </option>
                  )),
                ])}
              </select>
            </label>
            <label>
              <span className="sr-only">Status</span>
              <select
                value={filters.status}
                onChange={(event) => change({ status: event.target.value as CellarFilters["status"] })}
                className={SELECT}
              >
                <option value="">Any status</option>
                {statuses.map((status: DrinkStatus | null) => (
                  <option key={status ?? "none"} value={status ?? "none"}>
                    {status ? STATUS_WORDS[status] : NO_WINDOW_WORD}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </form>

        <div className={`flex items-center justify-between gap-3 ${filtering ? "min-h-11" : ""}`}>
          <p role="status" className="text-sm text-ink/80">
            {totals.wines === 0
              ? "Nothing in the cellar matches."
              : `${countOf(totals.bottles, "bottle")} of ${countOf(totals.wines, "wine")}${filtering ? " match" : ""}`}
          </p>
          {filtering && (
            <button
              type="button"
              onClick={() => setFilters(NO_FILTERS)}
              className={`min-h-11 shrink-0 px-2 text-sm text-sky underline underline-offset-2 ${FOCUS}`}
            >
              Show everything
            </button>
          )}
        </div>

        {groups.map(({ status, wines: under, bottles }) => {
          const id = `status-${status ?? "none"}`;
          return (
            <section key={id} aria-labelledby={id} className="flex flex-col gap-1">
              <h3 id={id} className="flex items-baseline justify-between gap-2 px-1 pt-1">
                <span className="flex items-center gap-2 text-base font-semibold text-ink">
                  {status && <StatusDot status={status} />}
                  {status ? STATUS_WORDS[status] : NO_WINDOW_WORD}
                </span>
                <span className="text-sm font-normal text-ink/70 tabular-nums">
                  {countOf(bottles, "bottle")}
                  {under.length !== bottles && `, ${countOf(under.length, "wine")}`}
                </span>
              </h3>
              <ul className="flex flex-col overflow-hidden rounded-card border border-mist bg-white">
                {under.map((wine) => (
                  <WineRow key={wine.id} wine={wine} year={year} onResearched={() => router.refresh()} />
                ))}
              </ul>
            </section>
          );
        })}
      </section>
    </div>
  );
}
