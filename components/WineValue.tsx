"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { PaidField } from "@/components/PaidField";
import type { Confidence, PriceEstimate } from "@/lib/ai/types";
import { countOf } from "@/lib/cellar/list";
import { formatCents, paidFieldText, parsePaid, rangeText } from "@/lib/value/money";

/** One bottle in the cellar, as the card offers it for "what you paid". */
export type PaidBottle = {
  id: number;
  /** "November 1, 2026". */
  addedDay: string;
  paidCents: number | null;
};

type WineValueProps = {
  wineId: number;
  /** The estimate per bottle from the newest research; null when it found none or there is no research. */
  price: PriceEstimate | null;
  /** True once the wine has been researched, so "No price found" can be said rather than "not researched yet". */
  researched: boolean;
  /** "November 20, 2026": when the prices were seen, or when the research ran. Empty when not known. */
  pricedDay: string;
  /** The wine's bottles in the cellar, oldest first. */
  bottles: PaidBottle[];
};

const CONFIDENCE: Record<Confidence, { word: string; dots: string }> = {
  high: { word: "High", dots: "●●●" },
  medium: { word: "Medium", dots: "●●○" },
  low: { word: "Low", dots: "●○○" },
};

const CARD = "flex flex-col gap-3 rounded-card border border-mist bg-white p-4 text-left";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY = `flex min-h-12 flex-1 items-center justify-center rounded-card bg-burgundy px-4 text-center text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
const QUIET = `flex min-h-12 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy active:bg-mist/40 disabled:opacity-60 ${FOCUS}`;
const SMALL_LINK = `flex min-h-11 items-center text-sm text-sky underline underline-offset-2 ${FOCUS}`;

function webAddress(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
  } catch {
    return null;
  }
}

/** "$24 a bottle", "$24 for this bottle", "Noted for 2 of 3 bottles, $68 in all", or "Not noted yet". */
export function paidSummary(bottles: readonly PaidBottle[]): string {
  const noted = bottles.filter((bottle) => bottle.paidCents !== null).map((bottle) => bottle.paidCents as number);
  if (noted.length === 0) return "Not noted yet.";
  if (noted.length === bottles.length && noted.every((cents) => cents === noted[0])) {
    return bottles.length === 1 ? `${formatCents(noted[0])} for this bottle.` : `${formatCents(noted[0])} a bottle.`;
  }
  const total = formatCents(noted.reduce((sum, cents) => sum + cents, 0));
  return noted.length === bottles.length
    ? `${total} for the ${bottles.length} bottles.`
    : `Noted for ${noted.length} of ${bottles.length} bottles, ${total} in all.`;
}

/**
 * "What it is worth" on the wine page: the estimated retail price per bottle
 * from the newest research, with its confidence and sources, always called an
 * estimate; "No price found" when the research found no reliable price; and
 * what was paid for the bottles in the cellar, which can be noted or changed
 * here for every bottle at once or for one.
 */
export function WineValue({ wineId, price, researched, pricedDay, bottles }: WineValueProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState("");
  const [which, setWhich] = useState<"all" | number>("all");
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function open() {
    const first = bottles[0]?.paidCents ?? null;
    setAmount(paidFieldText(bottles.every((bottle) => bottle.paidCents === first) ? first : null));
    setWhich("all");
    setError(undefined);
    setNotice(null);
    setEditing(true);
  }

  function choose(value: string) {
    const next = value === "all" ? "all" : Number(value);
    setWhich(next);
    if (next !== "all") setAmount(paidFieldText(bottles.find((bottle) => bottle.id === next)?.paidCents ?? null));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const parsed = parsePaid(amount);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(undefined);
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/wines/${wineId}/paid`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paid: parsed.cents === null ? null : parsed.cents / 100, ...(which === "all" ? {} : { bottleId: which }) }),
      });
      const result = (await response.json().catch(() => null)) as { error?: string; paid?: string } | null;
      if (!response.ok) {
        if (typeof result?.paid === "string") setError(result.paid);
        throw new Error(result?.error ?? "That did not save. Try again.");
      }
      setEditing(false);
      setNotice("Saved.");
      router.refresh();
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : "That did not save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const sources = price?.sources.filter((source) => webAddress(source.url)) ?? [];

  return (
    <section id="value" aria-labelledby="value-heading" data-testid="wine-value" className={CARD}>
      <h2 id="value-heading" className="text-lg font-semibold text-burgundy">
        What it is worth
      </h2>

      {price ? (
        <div data-testid="price-estimate" className="flex flex-col gap-1">
          <p className="text-lg font-semibold text-ink tabular-nums">
            Estimate: {rangeText(price.low, price.high)} a bottle
          </p>
          {bottles.length > 1 && (
            <p className="text-base text-ink tabular-nums">
              About {rangeText(price.low * bottles.length, price.high * bottles.length)} for the {bottles.length} in the cellar.
            </p>
          )}
          <p className="text-sm text-ink">
            Confidence: {CONFIDENCE[price.confidence].word}{" "}
            <span aria-hidden="true" className="tracking-widest">
              {CONFIDENCE[price.confidence].dots}
            </span>
          </p>
          <p className="text-sm text-ink/70">
            An estimate of what shops ask for it now{pricedDay ? `, from prices seen ${pricedDay}` : ""}. Not an appraisal.
          </p>
          {sources.length > 0 && (
            <div className="flex flex-col pt-1">
              <h3 className="text-sm font-semibold text-ink">Where the prices came from</h3>
              <ul className="flex flex-col">
                {sources.map((source, index) => (
                  <li key={`${index}-${source.url}`}>
                    <a href={webAddress(source.url)!.href} target="_blank" rel="noopener noreferrer" className={`${SMALL_LINK} break-words`}>
                      {source.title.trim() || webAddress(source.url)!.hostname}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p data-testid="price-estimate" className="text-base text-ink">
          {researched
            ? "No price found. The research found no reliable price for this wine, so there is no estimate."
            : "No price yet. An estimate comes with the research."}
        </p>
      )}

      {bottles.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-mist pt-3">
          <h3 className="text-sm font-semibold text-ink">What you paid</h3>
          <p data-testid="paid-summary" className="text-base text-ink tabular-nums">
            {paidSummary(bottles)}
          </p>
          {editing ? (
            <form onSubmit={save} noValidate className="flex flex-col gap-3">
              {bottles.length > 1 && (
                <label className="flex flex-col gap-1 text-sm font-medium text-ink">
                  For
                  <select
                    className={`min-h-12 rounded-card border border-mist bg-white px-3 text-base text-ink ${FOCUS}`}
                    value={String(which)}
                    disabled={saving}
                    onChange={(event) => choose(event.target.value)}
                  >
                    <option value="all">Every bottle in the cellar ({countOf(bottles.length, "bottle")})</option>
                    {bottles.map((bottle, index) => (
                      <option key={bottle.id} value={String(bottle.id)}>
                        {`Bottle ${index + 1}${bottle.addedDay ? `, added ${bottle.addedDay}` : ""}${bottle.paidCents !== null ? ` (${formatCents(bottle.paidCents)})` : ""}`}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <PaidField label="What one bottle cost" value={amount} onChange={setAmount} error={error} disabled={saving} />
              <div className="flex gap-2">
                <button type="submit" disabled={saving} className={PRIMARY}>
                  {saving ? "Saving…" : "Save"}
                </button>
                <button type="button" disabled={saving} className={`${QUIET} flex-1`} onClick={() => setEditing(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className={QUIET} onClick={open}>
              {bottles.some((bottle) => bottle.paidCents !== null) ? "Change what you paid" : "Note what you paid"}
            </button>
          )}
          <p role="status" className="text-sm font-medium text-burgundy empty:hidden">
            {notice}
          </p>
        </div>
      )}
    </section>
  );
}
