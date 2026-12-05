"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Confidence, DrinkStatus } from "@/lib/ai/types";
import { Field, INPUT } from "@/components/WineFields";
import { type OwnDateChanges, type OwnDateErrors, WINDOW_DATES, type WindowDate } from "@/lib/research/own-dates";
import type { ResearchReport } from "@/lib/research/report";
import { PageHeading } from "@/components/PageHeading";
import { windowChangeLine } from "@/lib/research/window-change";

type DrinkingWindowProps = {
  wineId: number;
  /** The wine in a line of text, for the heading. */
  wineName: string;
  report: ResearchReport;
  /** How often to ask whether research has finished. For tests. */
  pollMs?: number;
};

type Reply = Partial<ResearchReport> & { error?: string; fields?: OwnDateErrors };

const LABELS: Record<WindowDate, string> = { readyFrom: "Ready from", peak: "At its best", drinkBy: "Drink by" };

// A word plus colour, never colour alone (DESIGN.md). The word stays in Ink so it is readable on white.
const STATUS: Record<DrinkStatus, { word: string; dot: string }> = {
  hold: { word: "Hold", dot: "bg-status-hold" },
  ready: { word: "Ready", dot: "bg-status-ready" },
  peak: { word: "Peak", dot: "bg-status-peak" },
  drink_up: { word: "Drink up", dot: "bg-status-drink-up" },
  past: { word: "Past", dot: "bg-status-past" },
};

const CONFIDENCE: Record<Confidence, { word: string; dots: string }> = {
  high: { word: "High", dots: "●●●" },
  medium: { word: "Medium", dots: "●●○" },
  low: { word: "Low", dots: "●○○" },
};

const PRIMARY =
  "flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60";

const SAVE_FAILED = "That did not save. Try again.";
const RESEARCH_FAILED = "The research did not start. Try again.";
const MAX_POLLS = 80;

type Texts = Record<WindowDate, string>;
const texts = (report: ResearchReport): Texts => ({
  readyFrom: report.window.readyFrom?.toString() ?? "",
  peak: report.window.peak?.toString() ?? "",
  drinkBy: report.window.drinkBy?.toString() ?? "",
});

const isReport = (reply: Reply | null): reply is ResearchReport =>
  Boolean(reply && reply.window && reply.own && Array.isArray(reply.history));

/** The researched dates alone, without a person's own. */
const researchedDates = (report: ResearchReport) =>
  report.research ? { readyFrom: report.research.readyFrom, peak: report.research.peak, drinkBy: report.research.drinkBy } : null;

/** True once any date field differs from the window in force. */
const datesEdited = (values: Texts, report: ResearchReport): boolean => {
  const shown = texts(report);
  return WINDOW_DATES.some((date) => values[date].trim() !== shown[date]);
};

/** Where saving or going back leads: the wine page, at its drinking window card. */
const wineWindowAddress = (wineId: number) => `/wines/${wineId}#drinking-window`;

/**
 * A wine's drinking window: see what the research says, set any date by hand,
 * go back to the researched date, and research the wine again.
 */
export function DrinkingWindow({ wineId, wineName, report: initial, pollMs = 1500 }: DrinkingWindowProps) {
  const router = useRouter();
  const [report, setReport] = useState(initial);
  const reportRef = useRef(report);
  useEffect(() => {
    reportRef.current = report;
  }, [report]);
  const [values, setValues] = useState<Texts>(() => texts(initial));
  /** Dates typed into since the last save; a research result arriving does not overwrite them. */
  const [touched, setTouched] = useState<Partial<Record<WindowDate, boolean>>>({});
  const [errors, setErrors] = useState<OwnDateErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const touchedRef = useRef(touched);
  useEffect(() => {
    touchedRef.current = touched;
  }, [touched]);

  /** Takes a fresh report, keeping whatever is half-typed. */
  function show(next: ResearchReport, keepTyping: boolean) {
    setReport(next);
    const fresh = texts(next);
    if (keepTyping) {
      setValues((previous) => {
        const merged = { ...fresh };
        for (const date of WINDOW_DATES) if (touchedRef.current[date]) merged[date] = previous[date];
        return merged;
      });
    } else {
      setValues(fresh);
      setTouched({});
    }
  }

  // While research is under way, ask now and then whether it has arrived.
  const researching = report.researching;
  const researchCount = report.history.length;
  useEffect(() => {
    if (!researching) return;
    let stopped = false;
    let polls = 0;
    let timer: ReturnType<typeof setTimeout>;
    // The research in force when this round began, to say what the new one changed.
    const before = researchedDates(reportRef.current);
    const ask = async () => {
      if (stopped) return;
      polls += 1;
      try {
        const response = await fetch(`/api/wines/${wineId}/research`);
        const reply = (await response.json().catch(() => null)) as Reply | null;
        if (stopped) return;
        if (response.ok && isReport(reply) && !reply.researching) {
          show(reply, true);
          setNotice(
            reply.history.length > researchCount
              ? windowChangeLine(before, researchedDates(reply), reply.own)
              : "The research did not come back. Try again later.",
          );
          return;
        }
      } catch {
        // A dropped connection: try again on the next round.
      }
      if (polls < MAX_POLLS) timer = setTimeout(ask, pollMs);
      else {
        setReport((previous) => ({ ...previous, researching: false }));
        setNotice("The research is taking a while. Look again later.");
      }
    };
    timer = setTimeout(ask, pollMs);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [researching, researchCount, wineId, pollMs]);

  async function send(method: "PUT" | "DELETE", changes?: OwnDateChanges): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/wines/${wineId}/research/override`, {
        method,
        ...(changes ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes) } : {}),
      });
      const reply = (await response.json().catch(() => null)) as Reply | null;
      if (!response.ok || !isReport(reply)) {
        setErrors(reply?.fields ?? {});
        throw new Error(reply?.error ?? SAVE_FAILED);
      }
      setErrors({});
      // Only the dates just sent are settled; others half-typed stay.
      if (changes && method === "PUT") {
        const sent = new Set(Object.keys(changes));
        const stillTouched = Object.fromEntries(WINDOW_DATES.filter((d) => touched[d] && !sent.has(d)).map((d) => [d, true]));
        touchedRef.current = stillTouched;
        setTouched(stillTouched);
        show(reply, true);
      } else show(reply, false);
      return true;
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const changes: OwnDateChanges = {};
    const problems: OwnDateErrors = {};
    for (const date of WINDOW_DATES) {
      const text = values[date].trim();
      if (text === "") {
        // Emptying your own date goes back to the research.
        if (report.own[date]) changes[date] = null;
      } else if (!/^\d{4}$/.test(text)) {
        problems[date] = "Give a year, like 2031.";
      } else if (Number(text) !== report.window[date]) {
        changes[date] = Number(text);
      }
    }
    setErrors(problems);
    if (Object.keys(problems).length > 0) {
      setNotice("Some dates need another look.");
      return;
    }
    if (Object.keys(changes).length === 0) {
      setValues(texts(report));
      setTouched({});
      setNotice("Nothing to change.");
      return;
    }
    if (await send("PUT", changes)) {
      setNotice("Saved.");
      router.push(wineWindowAddress(wineId));
    }
  }

  async function backToResearch(date: WindowDate) {
    if (await send("PUT", { [date]: null })) setNotice(`${LABELS[date]} is back to the research.`);
  }

  async function researchAgain() {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/wines/${wineId}/research`, { method: "POST" });
      const reply = (await response.json().catch(() => null)) as Reply | null;
      if (!response.ok || !isReport(reply)) throw new Error(reply?.error ?? RESEARCH_FAILED);
      show(reply, true);
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : RESEARCH_FAILED);
    } finally {
      setBusy(false);
    }
  }

  const { research, status } = report;
  const anyOwn = WINDOW_DATES.some((date) => report.own[date]);
  const edited = datesEdited(values, report);
  const back = wineWindowAddress(wineId);

  function hint(date: WindowDate): string {
    const researched = research?.[date] ?? null;
    if (report.own[date]) return researched === null ? "Your own date." : `Your own date. The research says ${researched}.`;
    if (researched !== null) return "From the research. Change it to set your own.";
    return research ? "The research could not say. Add your own." : "Not researched yet. Add your own.";
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <PageHeading>Drinking window</PageHeading>
        <p className="text-sm text-ink/80">{wineName}</p>
      </div>

      <section aria-label="What the research says" className="flex flex-col gap-2 rounded-card border border-mist bg-white p-4 text-left">
        {status && (
          <p className="flex items-center gap-2 text-base font-semibold text-ink">
            <span aria-hidden="true" className={`h-3 w-3 rounded-full ${STATUS[status].dot}`} />
            {STATUS[status].word}
            {anyOwn && <span className="text-sm font-normal text-ink/70">by your dates</span>}
          </p>
        )}
        {research ? (
          <>
            <p className="text-sm text-ink">
              Confidence: {CONFIDENCE[research.confidence].word}{" "}
              <span aria-hidden="true" className="tracking-widest">
                {CONFIDENCE[research.confidence].dots}
              </span>
            </p>
            <p className="text-sm text-ink/80">{research.reason}</p>
          </>
        ) : (
          <p className="text-sm text-ink/80">
            {researching ? "The research is on its way." : "This wine has not been researched yet."}
          </p>
        )}
        <button
          type="button"
          onClick={researchAgain}
          disabled={busy || researching}
          className="mt-1 flex min-h-12 items-center justify-center rounded-card border border-mist bg-white px-4 text-base font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/40 disabled:text-ink/50"
        >
          {researching ? "Researching…" : research ? "Research again" : "Research this wine"}
        </button>
        {research && (
          <p className="text-sm text-ink/70">
            {report.history.length === 1 ? "Researched once." : `Researched ${report.history.length} times; this is the latest.`}{" "}
            Your own dates stay when the research is run again.
          </p>
        )}
      </section>

      {WINDOW_DATES.map((date) => (
        <div key={date} className="flex flex-col gap-1">
          <Field label={LABELS[date]} error={errors[date]} hint={hint(date)}>
            {(props) => (
              <input
                {...props}
                className={`${INPUT} text-lg font-semibold`}
                inputMode="numeric"
                maxLength={4}
                placeholder="Year"
                value={values[date]}
                disabled={busy}
                autoComplete="off"
                onChange={(e) => {
                  setNotice(null);
                  setTouched((previous) => ({ ...previous, [date]: true }));
                  setValues((previous) => ({ ...previous, [date]: e.target.value }));
                }}
              />
            )}
          </Field>
          {report.own[date] && (
            <button
              type="button"
              onClick={() => backToResearch(date)}
              disabled={busy}
              aria-label={`${LABELS[date]}: go back to the research`}
              className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 disabled:text-ink/50"
            >
              Go back to the research
            </button>
          )}
        </div>
      ))}

      {/* Stays within reach of a thumb. */}
      <div className="sticky bottom-0 -mx-6 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
          {busy ? "One moment…" : notice}
        </p>
        {/* "Save dates" only once a date has been changed; until then the way on is back to the wine. */}
        {edited ? (
          <>
            <button type="submit" disabled={busy} className={PRIMARY}>
              Save dates
            </button>
            <Link href={back} className="flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2">
              Back to the wine
            </Link>
          </>
        ) : (
          <Link href={back} className={PRIMARY}>
            Back to the wine
          </Link>
        )}
      </div>
    </form>
  );
}
