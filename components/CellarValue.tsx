import Link from "next/link";
import { StatusChip } from "@/components/StatusChip";
import { countOf } from "@/lib/cellar/list";
import { formatCents, rangeText } from "@/lib/value/money";
import type { CellarValue as Value, StatusValue } from "@/lib/value/value";

const CARD = "flex flex-col gap-3 rounded-card border border-mist bg-white p-4 text-left";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";

function statusLine(group: StatusValue): string {
  const parts = [countOf(group.bottles, "bottle")];
  if (group.estimate) parts.push(`about ${rangeText(group.estimate.low, group.estimate.high)}`);
  if (group.priced < group.bottles) parts.push(group.priced === 0 ? "no prices found" : `${group.bottles - group.priced} with no price`);
  return parts.join(" · ");
}

/**
 * What the cellar is worth: the estimated total from each wine's retail price
 * estimate, what was paid where it was noted, the most valuable bottles, and
 * the value by drinking status, so bottles worth the most and past their best
 * stand out. Every figure is called an estimate; nothing is guessed.
 */
export function CellarValue({ value }: { value: Value }) {
  if (value.bottles === 0) {
    return <p className="text-base text-ink/80">Nothing in the cellar yet, so there is nothing to add up.</p>;
  }
  const unpriced = value.bottles - value.priced;
  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="total-heading" data-testid="value-total" className={CARD}>
        <h2 id="total-heading" className="text-lg font-semibold text-burgundy">
          Estimated value
        </h2>
        {value.estimate ? (
          <p className="text-2xl font-semibold text-ink tabular-nums">{rangeText(value.estimate.low, value.estimate.high)}</p>
        ) : (
          <p className="text-base text-ink">No prices found yet.</p>
        )}
        <p className="text-sm text-ink/80">
          {value.priced === value.bottles
            ? `For all ${countOf(value.bottles, "bottle")} in the cellar.`
            : value.priced === 0
              ? `None of the ${countOf(value.bottles, "bottle")} in the cellar has a price yet.`
              : `For ${value.priced} of the ${countOf(value.bottles, "bottle")} in the cellar. ${countOf(unpriced, "bottle")} with no price found ${unpriced === 1 ? "is" : "are"} left out.`}
        </p>
        <div className="flex flex-col border-t border-mist pt-3">
          <h3 className="text-sm font-semibold text-ink">What you paid</h3>
          <p data-testid="value-paid" className="text-base text-ink tabular-nums">
            {value.paid
              ? value.paid.bottles === value.bottles
                ? `${formatCents(value.paid.cents)} for all of them.`
                : `${formatCents(value.paid.cents)} for the ${countOf(value.paid.bottles, "bottle")} where it was noted.`
              : "Not noted for any bottle yet. Add it on a wine's page."}
          </p>
        </div>
        <p className="text-sm text-ink/70">
          These are estimates from the research, from what shops ask now. They are not an appraisal.
        </p>
      </section>

      {value.pastBest && (
        <section aria-labelledby="past-best-heading" data-testid="value-past-best" className={CARD}>
          <h2 id="past-best-heading" className="text-lg font-semibold text-burgundy">
            Worth opening soon
          </h2>
          <p className="text-base text-ink tabular-nums">
            {countOf(value.pastBest.bottles, "bottle")} worth about {rangeText(value.pastBest.estimate.low, value.pastBest.estimate.high)}{" "}
            {value.pastBest.bottles === 1 ? "is" : "are"} at Drink up or Past. Best opened rather than kept.
          </p>
        </section>
      )}

      {value.mostValuable.length > 0 && (
        <section aria-labelledby="valuable-heading" className={CARD}>
          <h2 id="valuable-heading" className="text-lg font-semibold text-burgundy">
            The most valuable bottles
          </h2>
          <ol className="flex flex-col divide-y divide-mist">
            {value.mostValuable.map((wine) => (
              <li key={wine.id}>
                <Link href={`/wines/${wine.id}#value`} className={`flex min-h-12 flex-col gap-1 py-2 ${FOCUS}`}>
                  <span className="text-base font-semibold break-words text-ink">
                    {wine.producer} {wine.name} {wine.vintage ?? "NV"}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink/80 tabular-nums">
                    <StatusChip status={wine.status} size="small" />
                    <span>
                      {rangeText(wine.price!.low, wine.price!.high)} a bottle
                      {wine.bottles > 1 ? ` · ${wine.bottles} in the cellar` : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section aria-labelledby="by-status-heading" className={CARD}>
        <h2 id="by-status-heading" className="text-lg font-semibold text-burgundy">
          By drinking status
        </h2>
        <ul data-testid="value-by-status" className="flex flex-col gap-2">
          {value.byStatus.map((group) => (
            <li key={group.status ?? "none"} className="flex flex-col items-start gap-1">
              <StatusChip status={group.status} />
              <span className="text-base text-ink tabular-nums">{statusLine(group)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
