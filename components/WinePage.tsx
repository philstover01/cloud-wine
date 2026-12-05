import Link from "next/link";
import { type BottleView, Bottles } from "@/components/Bottles";
import { AddMore } from "@/components/AddMore";
import { BottlePlaces } from "@/components/BottlePlaces";
import { WineResearchNote } from "@/components/ResearchNote";
import { StatusChip } from "@/components/StatusChip";
import { hasProfile } from "@/lib/ai/profile";
import type { Confidence, WineColour } from "@/lib/ai/types";
import { dayKey } from "@/lib/cellar/consumed-details";
import { windowLine } from "@/lib/cellar/list";
import { WINDOW_DATES, type WindowDate } from "@/lib/research/own-dates";
import type { ResearchEntry } from "@/lib/research/report";
import { isUnderWay } from "@/lib/research/state";
import { type WindowTimeline, windowTimeline } from "@/lib/research/timeline";
import { fromResearchLine } from "@/lib/wines/from-research";
import { aboutThePlace, ladderLine } from "@/lib/origins/ladder";
import type { WinePageBottle, WinePageData } from "@/lib/wines/page";
import { PageHeading } from "@/components/PageHeading";
import { WineValue } from "@/components/WineValue";

type WinePageProps = {
  wine: WinePageData;
  /** The day the status was worked out for, and the one marked on the timeline. */
  today: Date;
};

const COLOUR_NAMES: Record<WineColour, string> = { red: "Red", white: "White", rose: "Rosé", orange: "Orange" };

// High / Medium / Low as a word with three, two or one filled dots. No colour coding (DESIGN.md).
const CONFIDENCE: Record<Confidence, { word: string; dots: string }> = {
  high: { word: "High", dots: "●●●" },
  medium: { word: "Medium", dots: "●●○" },
  low: { word: "Low", dots: "●○○" },
};

const DATE_LABELS: Record<WindowDate, string> = { readyFrom: "Ready from", peak: "At its best", drinkBy: "Drink by" };

/** What the window rests on, one line per rung of the confidence ladder (docs/ROADMAP.md). */
export const RUNG_LINES: Record<number, string> = {
  1: "From a published window for this very wine and year.",
  2: "From how this wine has kept in other years.",
  3: "From the grape, the place and how the year went there.",
  4: "From what is on the label and broad rules for wines like it.",
};

const CARD = "flex flex-col gap-3 rounded-card border border-mist bg-white p-4 text-left";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const QUIET_BUTTON = `flex min-h-12 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy active:bg-mist/40 ${FOCUS}`;
const SMALL_LINK = `flex min-h-11 items-center text-sm text-sky underline underline-offset-2 ${FOCUS}`;

const DAY = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" });
/** "December 1, 2026", in the server's own time zone. Empty for a date that cannot be read. */
function dayOf(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? DAY.format(date) : "";
}

const CALENDAR_DAY = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** When the prices were seen: the research's own date for them, or the day the research ran. */
function pricedDayOf(research: ResearchEntry | null): string {
  const asOf = research?.price?.asOf;
  if (asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    const date = new Date(`${asOf}T00:00:00Z`);
    if (!Number.isNaN(date.getTime())) return CALENDAR_DAY.format(date);
  }
  return research ? dayOf(research.createdAt) : "";
}

/** "Barolo · Piedmont · Italy", leaving out what is not known or repeats. */
function placeOf(wine: WinePageData): string {
  const parts: string[] = [];
  for (const part of [wine.vineyard, wine.appellation, wine.region, wine.country]) {
    const text = part?.trim();
    if (text && !parts.some((seen) => seen.toLowerCase() === text.toLowerCase())) parts.push(text);
  }
  return parts.join(" · ");
}

/** "Nebbiolo · Red · still". */
function kindOf(wine: WinePageData): string {
  const grapes = wine.grapes.map((grape) => grape.trim()).filter(Boolean).join(", ");
  return [grapes, wine.colour ? COLOUR_NAMES[wine.colour] : "", wine.style?.trim() ?? ""].filter(Boolean).join(" · ");
}

/** Only ordinary web addresses become links; research text is not trusted to hold anything else. */
function webAddress(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
  } catch {
    return null;
  }
}

/** The window in words, for people who cannot see the line. */
function timelineInWords(wine: WinePageData, year: number): string {
  const { window } = wine.report;
  const parts = WINDOW_DATES.filter((date) => window[date] !== null).map(
    (date) => `${DATE_LABELS[date].toLowerCase()} ${window[date]}`,
  );
  const text = parts.join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}. Today is in ${year}.`;
}

function Timeline({ line, words }: { line: WindowTimeline; words: string }) {
  // Keeps the word "Today" inside the card when the mark is near an edge.
  const todayLabel =
    line.today < 12 ? "left-0" : line.today > 88 ? "right-0" : "left-1/2 -translate-x-1/2";
  return (
    <div role="img" aria-label={words} data-testid="timeline" className="flex flex-col gap-1">
      <div className="relative mt-6 h-6">
        <div className="absolute inset-x-0 top-2 h-2 rounded-full bg-mist/60" />
        {line.span && (
          <div
            data-part="window"
            className={`absolute top-2 h-2 bg-sky ${line.span.openStart ? "" : "rounded-l-full"} ${line.span.openEnd ? "" : "rounded-r-full"}`}
            style={{ left: `${line.span.start}%`, width: `${Math.max(line.span.end - line.span.start, 1)}%` }}
          />
        )}
        {line.peak !== null && (
          <div
            data-part="peak"
            className="absolute top-1 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-white bg-burgundy"
            style={{ left: `${line.peak}%` }}
          />
        )}
        <div data-part="today" className="absolute -top-1 h-8 w-0.5 -translate-x-1/2 bg-ink" style={{ left: `${line.today}%` }}>
          <span className={`absolute bottom-full pb-0.5 text-xs font-semibold whitespace-nowrap text-ink ${todayLabel}`}>Today</span>
        </div>
      </div>
      <div className="flex justify-between text-xs text-ink/70">
        <span>{line.fromYear}</span>
        <span>{line.toYear}</span>
      </div>
    </div>
  );
}

function Sources({ research }: { research: ResearchEntry }) {
  const sources = research.sources.filter((source) => source.title.trim() || source.url.trim());
  if (sources.length === 0) return <p className="text-sm text-ink/70">No sources to show for this one.</p>;
  return (
    <div className="flex flex-col">
      <h3 className="text-sm font-semibold text-ink">Sources</h3>
      <ul className="flex flex-col">
        {sources.map((source, index) => {
          const address = webAddress(source.url);
          const title = source.title.trim() || address?.hostname || source.url;
          return (
            <li key={`${index}-${source.url}`}>
              {address ? (
                <a href={address.href} target="_blank" rel="noopener noreferrer" className={`${SMALL_LINK} break-words`}>
                  {title}
                </a>
              ) : (
                <span className="flex min-h-11 items-center text-sm break-words text-ink/80">{title}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "Sonoma County and Lodi", each a link to the page that says so when there is one. */
function GrapeAreas({ research }: { research: ResearchEntry | null }) {
  const areas = (research?.grapeSources ?? []).filter((entry) => entry.area.trim());
  if (areas.length === 0) return null;
  return (
    <div data-testid="grape-sources" className="flex flex-col">
      <h3 className="text-sm font-semibold text-ink">Where the grapes come from</h3>
      <ul className="flex flex-col">
        {areas.map((entry, index) => {
          const address = entry.source ? webAddress(entry.source.url) : null;
          return (
            <li key={`${index}-${entry.area}`}>
              {address ? (
                <a href={address.href} target="_blank" rel="noopener noreferrer" className={`${SMALL_LINK} break-words`}>
                  {entry.area}
                </a>
              ) : (
                <span className="flex min-h-11 items-center text-base break-words text-ink">{entry.area}</span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-ink/70">The label names a wider area because the wine blends grapes from these.</p>
    </div>
  );
}

/**
 * Where the wine comes from: its place as a ladder from the country down
 * (`placeLadder`), a line about the most specific place the table describes,
 * and, for a wine labeled with a whole state or country, the areas its grapes
 * come from. Left out when the wine names no place, or only its country.
 */
export function PlaceCard({ wine }: { wine: Pick<WinePageData, "ladder" | "report"> }) {
  const ladder = wine.ladder ?? [];
  const research = wine.report.research;
  const about = aboutThePlace(ladder);
  // A country alone says no more than the line under the heading.
  if (ladder.length <= 1 && !about && (research?.grapeSources ?? []).length === 0) return null;
  return (
    <section aria-labelledby="place-heading" data-testid="place-card" className={CARD}>
      <h2 id="place-heading" className="text-lg font-semibold text-burgundy">
        Where it comes from
      </h2>
      {ladder.length > 0 && (
        <p data-testid="place-ladder" className="text-base text-ink">
          {ladderLine(ladder)}
        </p>
      )}
      {about && (
        <div className="flex flex-col">
          <h3 className="text-sm font-semibold text-ink">About {about.name}</h3>
          <p data-testid="place-about" className="text-base text-ink">
            {about.about}
          </p>
        </div>
      )}
      <GrapeAreas research={research} />
    </section>
  );
}

/**
 * "About this wine": the profile from the newest research, in the app's own
 * words. Left out when the wine has not been researched or the research found
 * nothing reliable to say. Its sources are the drinking window's, listed there.
 */
export function AboutCard({ research }: { research: ResearchEntry | null }) {
  const profile = research?.profile;
  if (!hasProfile(profile)) return null;
  const lines = [profile.style, profile.taste].filter((text): text is string => Boolean(text));
  return (
    <section aria-labelledby="about-heading" data-testid="about-wine" className={CARD}>
      <h2 id="about-heading" className="text-lg font-semibold text-burgundy">
        About this wine
      </h2>
      {lines.map((text) => (
        <p key={text} className="text-base text-ink">
          {text}
        </p>
      ))}
      {profile.producer && (
        <div className="flex flex-col">
          <h3 className="text-sm font-semibold text-ink">The producer</h3>
          <p className="text-base text-ink">{profile.producer}</p>
        </div>
      )}
      {profile.foods.length > 0 && (
        <div className="flex flex-col">
          <h3 className="text-sm font-semibold text-ink">Good with</h3>
          <p className="text-base text-ink">{profile.foods.join(" · ")}</p>
        </div>
      )}
      <p className="text-sm text-ink/70">
        {research && research.sources.length > 0
          ? "In our own words, from the research. Its sources are listed under the drinking window."
          : "In our own words, from the research."}
      </p>
    </section>
  );
}

function WindowCard({ wine, today }: WinePageProps) {
  const { report } = wine;
  const { research, status, window, own } = report;
  const year = today.getFullYear();
  const line = windowTimeline(window, today);
  const summary = windowLine(status, window, year);
  const anyOwn = WINDOW_DATES.some((date) => own[date]);
  const underWay = isUnderWay(report.state);

  return (
    <section id="drinking-window" aria-labelledby="window-heading" className={CARD}>
      <h2 id="window-heading" className="text-lg font-semibold text-burgundy">
        Drinking window
      </h2>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusChip status={status} />
        {summary && <span className="text-base text-ink">{summary.text}</span>}
      </p>

      {line ? (
        <>
          <Timeline line={line} words={timelineInWords(wine, year)} />
          <dl className="grid grid-cols-3 gap-2">
            {WINDOW_DATES.map((date) => (
              <div key={date} className="flex flex-col">
                <dt className="flex items-center gap-1 text-xs text-ink/70">
                  {date === "peak" && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-burgundy" />}
                  {DATE_LABELS[date]}
                </dt>
                <dd className="text-lg font-semibold text-ink">{window[date] ?? "Not known"}</dd>
                {own[date] && <dd className="text-xs text-ink/70">your date</dd>}
              </div>
            ))}
          </dl>
        </>
      ) : (
        !underWay &&
        report.state !== "failed" && (
          <p className="text-sm text-ink/80">This wine has not been researched yet, so there are no dates to show.</p>
        )
      )}
      {/* "Researching…" while it is waiting or running, and "Try again" if it failed; the page reads itself again when the research lands. */}
      <WineResearchNote key={`${report.state}-${report.history.length}`} wineId={wine.id} report={report} />

      {research && (
        <>
          <p className="text-sm text-ink">
            Confidence: {CONFIDENCE[research.confidence].word}{" "}
            <span aria-hidden="true" className="tracking-widest">
              {CONFIDENCE[research.confidence].dots}
            </span>
          </p>
          <p className="text-base text-ink">{research.reason}</p>
          {RUNG_LINES[research.rung] && <p className="text-sm text-ink/70">{RUNG_LINES[research.rung]}</p>}
          {anyOwn && <p className="text-sm text-ink/70">The confidence and reason are the research&rsquo;s; your own dates are marked.</p>}
          <Sources research={research} />
        </>
      )}
      {!research && line && (
        <p className="text-sm text-ink/80">
          {underWay || report.state === "failed" ? "These are your own dates." : "These are your own dates. This wine has not been researched yet."}
        </p>
      )}

      <Link href={`/wines/${wine.id}/window`} className={QUIET_BUTTON}>
        {research ? "Change the dates or research again" : "Research this wine or set dates"}
      </Link>
    </section>
  );
}

const stars = (rating: number) => "★".repeat(rating) + "☆".repeat(5 - rating);
const rated = (bottle: WinePageBottle) =>
  bottle.rating !== null && Number.isInteger(bottle.rating) && bottle.rating >= 1 && bottle.rating <= 5 ? bottle.rating : null;

function Rating({ rating }: { rating: number }) {
  return (
    <span className="whitespace-nowrap">
      <span aria-hidden="true">{stars(rating)}</span>
      <span className="sr-only">{rating} out of 5</span>
    </span>
  );
}

/** The bottles as the card shows them, with the days already in words. */
function bottleViews(wine: WinePageData): BottleView[] {
  return wine.bottles.map((bottle) => ({
    id: bottle.id,
    inCellar: bottle.inCellar,
    addedDay: dayOf(bottle.addedAt),
    drunkDay: bottle.inCellar ? "" : dayOf(bottle.consumedAt),
    drunkOn: bottle.inCellar ? null : bottle.drunkOn,
    rating: rated(bottle),
    note: bottle.note,
    event: bottle.event?.name ?? null,
  }));
}

/** The events the wine was opened at. Left out when there are none. */
function EventsCard({ wine }: { wine: WinePageData }) {
  if (wine.events.length === 0) return null;
  return (
    <section aria-labelledby="events-heading" className={CARD}>
      <h2 id="events-heading" className="text-lg font-semibold text-burgundy">
        Events
      </h2>
      <ul className="flex flex-col">
        {wine.events.map((event) => (
          <li key={event.id}>
            <Link href={`/events/${event.id}`} className={`flex min-h-11 flex-col justify-center py-1 ${FOCUS}`}>
              <span className="text-base break-words text-sky underline underline-offset-2">{event.name}</span>
              <span className="text-sm text-ink/70 tabular-nums">
                {[event.day, event.bottles > 1 ? `${event.bottles} bottles` : ""].filter(Boolean).join(" · ")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NotesCard({ wine }: { wine: WinePageData }) {
  const noted = wine.bottles
    .filter((bottle) => bottle.note)
    .sort((a, b) => (b.consumedAt ?? b.addedAt).localeCompare(a.consumedAt ?? a.addedAt));

  return (
    <section aria-labelledby="notes-heading" className={CARD}>
      <h2 id="notes-heading" className="text-lg font-semibold text-burgundy">
        Notes
      </h2>
      {noted.length === 0 ? (
        <p className="text-sm text-ink/80">No notes yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {noted.map((bottle) => {
            const rating = rated(bottle);
            return (
              <li key={bottle.id} className="flex flex-col gap-0.5">
                <p className="text-base break-words whitespace-pre-line text-ink">{bottle.note}</p>
                <p className="flex flex-wrap gap-x-2 text-sm text-ink/70">
                  <span>{dayOf(bottle.consumedAt ?? bottle.addedAt)}</span>
                  {rating !== null && <Rating rating={rating} />}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * One wine: its label, where it stands in its drinking window and why, and
 * its bottles, the events it was opened at and its notes. A bottle is marked as drunk here; the buttons lead
 * to the screens that change the wine and its dates.
 */
export function WinePage({ wine, today }: WinePageProps) {
  const place = placeOf(wine);
  const kind = kindOf(wine);
  const fromResearch = fromResearchLine(wine.fromResearch);
  return (
    <div className="flex flex-col gap-4">
            {wine.photo && (
        <div className="overflow-hidden rounded-card border border-mist bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wine.photo} alt="The label" className="mx-auto max-h-96 w-full object-contain" />
        </div>
      )}

      <div className="flex flex-col gap-0.5 text-left">
        <PageHeading>{wine.producer}</PageHeading>
        <p className="text-lg text-ink">
          {wine.name} {wine.vintage ?? "NV"}
        </p>
        {place && <p className="text-sm text-ink/70">{place}</p>}
        {kind && <p className="text-sm text-ink/70">{kind}</p>}
        {fromResearch && (
          <p data-testid="from-research" className="pt-1 text-xs text-ink/70">
            {fromResearch}
          </p>
        )}
      </div>

      <AboutCard research={wine.report.research} />
      <PlaceCard wine={wine} />
      <WindowCard wine={wine} today={today} />
      <Bottles wineId={wine.id} bottles={bottleViews(wine)} today={dayKey(today)} />
      <AddMore wineId={wine.id} />
      <BottlePlaces
        wineId={wine.id}
        bottles={wine.bottles.filter((bottle) => bottle.inCellar).map((bottle) => ({ id: bottle.id, place: bottle.place ?? null }))}
        hasCabinet={Boolean(wine.hasCabinet)}
      />
      <WineValue
        wineId={wine.id}
        price={wine.report.research?.price ?? null}
        researched={wine.report.research !== null}
        pricedDay={pricedDayOf(wine.report.research)}
        bottles={wine.bottles
          .filter((bottle) => bottle.inCellar)
          .map((bottle) => ({ id: bottle.id, addedDay: dayOf(bottle.addedAt), paidCents: bottle.paidCents ?? null }))}
      />
      <EventsCard wine={wine} />
      <NotesCard wine={wine} />

      <Link href={`/wines/${wine.id}/edit`} className={QUIET_BUTTON}>
        Change this wine
      </Link>
    </div>
  );
}
