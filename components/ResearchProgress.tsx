"use client";

import { useCallback, useEffect, useState } from "react";
import type { ResearchProgress as Progress } from "@/lib/research/progress";

type ResearchProgressProps = {
  /** How often to ask how far the research has got. For tests. */
  pollMs?: number;
};

type Reason = NonNullable<Progress["paused"]>["reason"];

// Why research has stopped for now, in plain words.
export const PAUSED_WORDS: Record<Reason, string> = {
  rate_limit: "Research is taking a short break and will carry on by itself.",
  usage_limit: "The AI plan has reached its limit for now. Research will carry on when there is room again.",
  sign_in: "Research is waiting for someone to sign in again on the computer that runs Cloud Wine.",
  setup: "Research is waiting for the AI provider to be set up.",
};

const isProgress = (reply: unknown): reply is Progress =>
  typeof reply === "object" && reply !== null && typeof (reply as Progress).total === "number" && typeof (reply as Progress).waiting === "number";

/**
 * How far background research has got: "12 of 87 researched", and why it has
 * stopped when it is paused. Shows nothing when no research is waiting.
 */
export function ResearchProgress({ pollMs = 4000 }: ResearchProgressProps) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = useCallback(async (url: string, method: "GET" | "POST"): Promise<Progress | null> => {
    try {
      const response = await fetch(url, { method });
      const reply: unknown = await response.json().catch(() => null);
      return response.ok && isProgress(reply) ? reply : null;
    } catch {
      return null;
    }
  }, []);

  const active = progress !== null && progress.waiting > 0;

  // Ask once when the screen opens, then keep asking only while research is under way.
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const next = await ask("/api/research", "GET");
      if (!cancelled && next) setProgress(next);
    };
    if (!active) {
      if (progress === null) void refresh();
      return () => {
        cancelled = true;
      };
    }
    const timer = setInterval(refresh, pollMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, ask, pollMs, progress]);

  if (!progress || progress.waiting === 0) return null;

  async function carryOn() {
    setBusy(true);
    const next = await ask("/api/research/resume", "POST");
    if (next) setProgress(next);
    setBusy(false);
  }

  const finished = progress.researched + progress.failed;
  const percent = progress.total > 0 ? Math.round((finished / progress.total) * 100) : 0;

  return (
    <section
      aria-label="Research progress"
      className="w-full rounded-card border border-mist bg-white px-4 py-3 text-left"
    >
      <p role="status" className="text-sm text-ink">
        <span className="font-medium">
          {progress.researched} of {progress.total} researched
        </span>
        {progress.paused ? <span className="text-ink/80"> · paused</span> : null}
      </p>
      <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-mist">
        <div className="h-full rounded-full bg-sky" style={{ width: `${percent}%` }} />
      </div>
      {progress.paused ? (
        <>
          <p className="mt-2 text-sm text-ink/80">{PAUSED_WORDS[progress.paused.reason]}</p>
          <button
            type="button"
            onClick={carryOn}
            disabled={busy}
            className="mt-2 min-h-11 rounded-card border border-mist px-4 text-sm font-medium text-ink disabled:opacity-60"
          >
            {busy ? "Trying…" : "Try again now"}
          </button>
        </>
      ) : (
        <p className="mt-2 text-sm text-ink/80">Working out when each wine will be at its best.</p>
      )}
    </section>
  );
}
