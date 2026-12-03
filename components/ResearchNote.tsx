"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { pausedWords } from "@/components/ResearchProgress";
import { StatusChip } from "@/components/StatusChip";
import type { Confidence } from "@/lib/ai/types";
import { windowLine } from "@/lib/cellar/list";
import type { ResearchReport } from "@/lib/research/report";
import { isResearchState, isUnderWay } from "@/lib/research/state";

// High / Medium / Low as a word with three, two or one filled dots. No colour coding (DESIGN.md).
const CONFIDENCE: Record<Confidence, { word: string; dots: string }> = {
  high: { word: "High", dots: "●●●" },
  medium: { word: "Medium", dots: "●●○" },
  low: { word: "Low", dots: "●○○" },
};

const TRY_AGAIN =
  "flex min-h-11 items-center justify-center rounded-card border border-mist bg-white px-4 text-sm font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/40 disabled:opacity-60";

const RESEARCH_FAILED = "The research did not work.";
const NOT_ASKED = "That did not go through. Try again.";

const isReport = (reply: unknown): reply is ResearchReport =>
  typeof reply === "object" && reply !== null && isResearchState((reply as ResearchReport).state) && Array.isArray((reply as ResearchReport).history);

/**
 * A wine's research as it stands, kept up to date: while research is waiting,
 * running or paused it asks again every few seconds, and stops once there is
 * an answer. `tryAgain` puts the wine back in line.
 */
export function useResearchReport(wineId: number, initial: ResearchReport | null, pollMs: number) {
  const [report, setReport] = useState<ResearchReport | null>(initial);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const unknown = report === null;
  const watching = unknown || isUnderWay(report.state);
  useEffect(() => {
    if (!watching) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      try {
        const response = await fetch(`/api/wines/${wineId}/research`);
        const reply: unknown = await response.json().catch(() => null);
        if (stopped) return;
        if (response.ok && isReport(reply)) {
          setReport(reply);
          // The answer is in: nothing more to ask.
          if (!isUnderWay(reply.state)) return;
        }
      } catch {
        // A dropped connection: ask again on the next round.
      }
      if (!stopped) timer = setTimeout(ask, pollMs);
    };
    // With nothing to show yet, ask at once.
    timer = setTimeout(ask, unknown ? 0 : pollMs);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [watching, unknown, wineId, pollMs]);

  const tryAgain = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/wines/${wineId}/research`, { method: "POST" });
      const reply: unknown = await response.json().catch(() => null);
      if (response.ok && isReport(reply)) setReport(reply);
      else setNotice(NOT_ASKED);
    } catch {
      setNotice(NOT_ASKED);
    } finally {
      setBusy(false);
    }
  }, [wineId]);

  return { report, busy, notice, tryAgain };
}

/** "Researching…", and how long it is likely to be. */
function UnderWay({ report }: { report: ResearchReport }) {
  if (report.state === "paused") {
    return <>{report.paused ? pausedWords(report.paused, report.signIn) : "Research has stopped for now and will carry on by itself."}</>;
  }
  return (
    <>
      <span className="font-medium">Researching…</span>{" "}
      {report.state === "running" ? "about a minute" : "other wines are ahead of this one"}
    </>
  );
}

type NoteProps = {
  wineId: number;
  /** How often to ask whether the research has arrived. For tests. */
  pollMs?: number;
};

/**
 * For the screen shown after a bottle is added: "Researching… about a minute",
 * then the drinking window, how sure it is and why, as soon as the research
 * lands. No reload needed. If the research failed it says so, with "Try again".
 */
export function AddedResearch({ wineId, pollMs = 3000 }: NoteProps) {
  const { report, busy, notice, tryAgain } = useResearchReport(wineId, null, pollMs);
  if (!report) return null;

  const { state, research, status, window } = report;
  const line = windowLine(status, window, new Date().getFullYear());
  const hasWindow = status !== null;

  return (
    <section aria-label="Drinking window" className="flex flex-col gap-2 rounded-card border border-mist bg-white p-4 text-left">
      {isUnderWay(state) && (
        <p role="status" data-research={state} className="text-base text-ink">
          <UnderWay report={report} />
        </p>
      )}
      {state === "failed" && (
        <p role="status" data-research="failed" className="text-base text-ink">
          {RESEARCH_FAILED}
        </p>
      )}
      {state === "none" && !hasWindow && (
        <p role="status" data-research="none" className="text-base text-ink/80">
          This wine has not been researched yet.
        </p>
      )}
      {hasWindow && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1" data-research-window="">
          <StatusChip status={status} />
          {line && <span className="text-base text-ink">{line.text}</span>}
        </p>
      )}
      {research && !isUnderWay(state) && (
        <>
          <p className="text-sm text-ink">
            Confidence: {CONFIDENCE[research.confidence].word}{" "}
            <span aria-hidden="true" className="tracking-widest">
              {CONFIDENCE[research.confidence].dots}
            </span>
          </p>
          <p className="text-sm text-ink">{research.reason}</p>
        </>
      )}
      {(state === "failed" || state === "paused" || state === "none") && (
        <button type="button" onClick={() => void tryAgain()} disabled={busy} className={`${TRY_AGAIN} self-start`}>
          {busy ? "Trying…" : state === "none" ? "Research this wine" : state === "paused" ? "Try again now" : "Try again"}
        </button>
      )}
      {notice && <p className="text-sm font-medium text-burgundy">{notice}</p>}
    </section>
  );
}

type WineResearchNoteProps = NoteProps & {
  /** The report the page was rendered with. */
  report: ResearchReport;
};

/**
 * For the wine page: "Researching…" while the wine's research is waiting or
 * running, and a plain message with "Try again" if it failed. When the
 * research lands the page is read again, so the window appears by itself.
 * Shows nothing once there is nothing to say.
 */
export function WineResearchNote({ wineId, report: initial, pollMs = 3000 }: WineResearchNoteProps) {
  const router = useRouter();
  const { report, busy, notice, tryAgain } = useResearchReport(wineId, initial, pollMs);
  const state = report?.state ?? initial.state;
  const results = report?.history.length ?? initial.history.length;

  // The page was rendered with an older answer: read it again.
  const stale = state !== initial.state || results !== initial.history.length;
  useEffect(() => {
    if (stale && !isUnderWay(state)) router.refresh();
  }, [stale, state, router]);

  if (!report || (!isUnderWay(state) && state !== "failed")) return notice ? <p className="text-sm font-medium text-burgundy">{notice}</p> : null;

  return (
    <div className="flex flex-col gap-2">
      <p role="status" data-research={state} className="text-sm text-ink">
        {state === "failed" ? RESEARCH_FAILED : <UnderWay report={report} />}
      </p>
      {(state === "failed" || state === "paused") && (
        <button type="button" onClick={() => void tryAgain()} disabled={busy} className={`${TRY_AGAIN} self-start`}>
          {busy ? "Trying…" : state === "paused" ? "Try again now" : "Try again"}
        </button>
      )}
      {notice && <p className="text-sm font-medium text-burgundy">{notice}</p>}
    </div>
  );
}
