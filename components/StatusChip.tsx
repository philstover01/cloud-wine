import type { DrinkStatus } from "@/lib/ai/types";

// DESIGN.md: always a word plus colour, never colour alone. The colour is a
// solid dot on a quiet tint of itself; the word stays in Ink, because Amber
// (and nearly Green and Sky) as small text on white falls short of WCAG AA.
const STATUS: Record<DrinkStatus, { word: string; chip: string; dot: string }> = {
  hold: { word: "Hold", chip: "border-status-hold/40 bg-status-hold/10", dot: "bg-status-hold" },
  ready: { word: "Ready", chip: "border-status-ready/40 bg-status-ready/10", dot: "bg-status-ready" },
  peak: { word: "Peak", chip: "border-status-peak/40 bg-status-peak/10", dot: "bg-status-peak" },
  drink_up: { word: "Drink up", chip: "border-status-drink-up/40 bg-status-drink-up/10", dot: "bg-status-drink-up" },
  past: { word: "Past", chip: "border-status-past/40 bg-status-past/10", dot: "bg-status-past" },
};

/** The word for a status, as it appears on chips and in the status filter. */
export const STATUS_WORDS = Object.fromEntries(
  Object.entries(STATUS).map(([status, { word }]) => [status, word]),
) as Record<DrinkStatus, string>;

/** What a wine with no drinking window yet says instead of a status. */
export const NO_WINDOW_WORD = "No window yet";

type StatusChipProps = {
  /** Null for a wine with no drinking window yet. */
  status: DrinkStatus | null;
  /** "small" for compact list rows: the same word and dot with less padding. */
  size?: "regular" | "small";
};

/** The status colour by itself, for beside the word (a heading, say). Never on its own. */
export function StatusDot({ status }: { status: DrinkStatus }) {
  return <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS[status].dot}`} />;
}

/** Hold, Ready, Peak, Drink up or Past as a small chip. */
export function StatusChip({ status, size = "regular" }: StatusChipProps) {
  const padding = size === "small" ? "px-2 py-0 leading-5" : "px-2.5 py-0.5";
  const base = `inline-flex shrink-0 items-center gap-1.5 rounded-full border ${padding} text-sm font-medium whitespace-nowrap`;
  if (status === null) {
    return <span className={`${base} border-mist bg-canvas font-normal text-ink/80`}>{NO_WINDOW_WORD}</span>;
  }
  const { word, chip, dot } = STATUS[status];
  return (
    <span data-status={status} className={`${base} text-ink ${chip}`}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
      {word}
    </span>
  );
}
