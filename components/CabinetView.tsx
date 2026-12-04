"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { capitalize, sectionsOf } from "@/components/PlacePicker";
import { STATUS_WORDS, StatusChip, StatusDot } from "@/components/StatusChip";
import { DRINK_STATUSES } from "@/lib/ai/types";
import {
  type CabinetPicture,
  type LayoutRow,
  type PlacedBottle,
  acrossWord,
  depthWord,
  mostUrgent,
  rowCapacity,
} from "@/lib/cabinet/layout";

/** What "find this bottle" shows: each bottle of the wine and what is in front of it. */
export type FoundView = {
  wineId: number;
  wine: string;
  placed: { bottleId: number; rowId: number; address: string; inFront: string[] }[];
  unplaced: number;
};

type CabinetViewProps = {
  picture: CabinetPicture;
  /** Set when the screen was opened to find a wine. */
  found?: FoundView | null;
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";

// The quiet tint a row takes from the most urgent status in it. The word is beside it, so the color is never alone.
const TINT: Record<string, string> = {
  hold: "bg-status-hold/10",
  ready: "bg-status-ready/10",
  peak: "bg-status-peak/10",
  drink_up: "bg-status-drink-up/10",
  past: "bg-status-past/10",
};

/** "Behind 1 bottle of A.", "Behind 2 bottles of A.", "Behind 3 bottles: A, then 2 of B." Null for a bottle at the front. */
export function behindWords(inFront: string[]): string | null {
  if (inFront.length === 0) return null;
  const count = inFront.length === 1 ? "1 bottle" : `${inFront.length} bottles`;
  // Bottles of one wine side by side in the queue are named once.
  const groups: { wine: string; count: number }[] = [];
  for (const wine of inFront) {
    const last = groups.at(-1);
    if (last?.wine === wine) last.count += 1;
    else groups.push({ wine, count: 1 });
  }
  if (groups.length === 1) return `Behind ${count} of ${groups[0].wine}.`;
  return `Behind ${count}: ${groups.map((group) => (group.count > 1 ? `${group.count} of ${group.wine}` : group.wine)).join(", then ")}.`;
}

/**
 * The cabinet: one rack per screen width, with tabs between racks. Each rack
 * is a tall column of rows, top row first; a row shows how many of its places
 * are filled and is tinted by the most urgent status in it, with the word. Tap
 * a row to see its bottles front to back. Opened to find a wine, the rows it
 * is in are marked and each bottle says what is in front of it.
 */
export function CabinetView({ picture, found }: CabinetViewProps) {
  const sections = useMemo(() => sectionsOf(picture), [picture]);
  const findRows = useMemo(() => new Set(found?.placed.map((one) => one.rowId) ?? []), [found]);
  const firstWithWine = sections.find(({ section }) => section.rows.some((row) => findRows.has(row.id)));
  const [sectionId, setSectionId] = useState<number | null>(firstWithWine?.section.id ?? sections[0]?.section.id ?? null);
  const [openRow, setOpenRow] = useState<number | null>(found?.placed[0]?.rowId ?? null);
  const current = sections.find((one) => one.section.id === sectionId) ?? sections[0];

  const inRow = (row: LayoutRow) => picture.placed.filter((one) => one.rowId === row.id);

  return (
    <div className="flex flex-col gap-3">
      {found && (
        <section aria-labelledby="find-heading" className="flex flex-col gap-1 rounded-card border border-sky bg-white p-3 text-left">
          <h2 id="find-heading" className="text-base font-semibold text-ink">
            Finding {found.wine}
          </h2>
          {found.placed.length === 0 ? (
            <p className="text-sm text-ink/80">No bottle of it has a place noted yet.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {found.placed.map((bottle) => (
                <li key={bottle.bottleId} className="text-sm text-ink">
                  <span className="font-medium">{bottle.address}</span>
                  {bottle.inFront.length > 0 && <span className="block text-ink/80">{behindWords(bottle.inFront)}</span>}
                </li>
              ))}
            </ul>
          )}
          {found.unplaced > 0 && (
            <p className="text-sm text-ink/80">
              {found.unplaced === 1 ? "1 more bottle has" : `${found.unplaced} more bottles have`} no place noted.
            </p>
          )}
          <Link href={`/wines/${found.wineId}`} className={`flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 ${FOCUS}`}>
            Back to the wine
          </Link>
        </section>
      )}

      <ul aria-label="What the colors mean" className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink">
        {DRINK_STATUSES.map((status) => (
          <li key={status} className="flex items-center gap-1.5">
            <StatusDot status={status} />
            {STATUS_WORDS[status]}
          </li>
        ))}
      </ul>

      {sections.length > 1 && (
        <div role="tablist" aria-label="Racks" className="flex gap-2 overflow-x-auto pb-1">
          {sections.map(({ section, cabinet }) => {
            const chosen = section.id === current?.section.id;
            const hasWine = section.rows.some((row) => findRows.has(row.id));
            return (
              <button
                key={section.id}
                type="button"
                role="tab"
                aria-selected={chosen}
                onClick={() => {
                  setSectionId(section.id);
                  setOpenRow(null);
                }}
                className={`min-h-11 shrink-0 rounded-full border px-3 text-sm font-medium ${FOCUS} ${
                  chosen ? "border-sky bg-sky text-white" : "border-mist bg-white text-ink"
                }`}
              >
                {cabinet ? `${cabinet} · ${section.name}` : section.name}
                {hasWine && <span className={chosen ? "" : "text-sky"}> ●<span className="sr-only"> has the wine</span></span>}
              </button>
            );
          })}
        </div>
      )}

      {current && (
        <section aria-labelledby="rack-heading" className="flex flex-col gap-1">
          <h2 id="rack-heading" className="px-1 text-base font-semibold text-ink">
            {current.cabinet ? `${current.cabinet} · ${current.section.name}` : current.section.name}
          </h2>
          <ol className="flex flex-col overflow-hidden rounded-card border border-mist bg-white">
            {current.section.rows.map((row) => {
              const here = inRow(row);
              const status = mostUrgent(here.map((one) => one.status));
              const open = openRow === row.id;
              const marked = findRows.has(row.id);
              return (
                <li key={row.id} className={`border-b border-mist last:border-b-0 ${marked ? "outline-2 -outline-offset-2 outline-sky" : ""}`}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenRow(open ? null : row.id)}
                    className={`flex min-h-12 w-full items-center gap-3 px-3 text-left ${status ? TINT[status] : ""} ${FOCUS}`}
                  >
                    <span className="w-16 shrink-0 text-base font-medium text-ink tabular-nums">Row {row.number}</span>
                    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-ink">
                      <span className="sr-only">, </span>
                      {status && (
                        <>
                          <StatusDot status={status} />
                          <span>{STATUS_WORDS[status]}</span>
                        </>
                      )}
                      {marked && <span className="font-medium text-sky">· this wine</span>}
                    </span>
                    <span className="shrink-0 text-sm text-ink/80 tabular-nums">
                      <span className="sr-only">, </span>
                      {here.length} of {rowCapacity(row)}
                      {row.bin !== null && " in the bin"}
                    </span>
                  </button>
                  {open && <RowBottles row={row} here={here} findWine={found?.wineId ?? null} />}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

/** A row's bottles, front to back on each side. */
function RowBottles({ row, here, findWine }: { row: LayoutRow; here: PlacedBottle[]; findWine: number | null }) {
  const line = (bottle: PlacedBottle | undefined, label: string | null, key: string) => (
    <li key={key} className="flex min-h-11 items-center gap-2 py-1">
      {label && <span className="w-24 shrink-0 text-sm text-ink/80">{capitalize(label)}</span>}
      {bottle ? (
        <Link
          href={`/wines/${bottle.wineId}`}
          className={`flex min-w-0 flex-1 items-center gap-2 text-sm ${bottle.wineId === findWine ? "font-semibold" : ""} text-ink ${FOCUS}`}
        >
          <span className="min-w-0 flex-1 truncate underline-offset-2 hover:underline">{bottle.wine}</span>
          <StatusChip status={bottle.status} size="small" />
        </Link>
      ) : (
        <span className="text-sm text-ink/60">Empty</span>
      )}
    </li>
  );

  if (row.bin !== null) {
    return (
      <ul aria-label={`Row ${row.number}`} className="flex flex-col border-t border-mist bg-canvas px-3">
        {here.length === 0 ? <li className="py-2 text-sm text-ink/60">The bin is empty.</li> : here.map((bottle) => line(bottle, null, String(bottle.bottleId)))}
      </ul>
    );
  }
  const sides = Array.from({ length: row.across }, (_, index) => index + 1);
  return (
    <div className="flex flex-col gap-2 border-t border-mist bg-canvas px-3 py-2">
      {sides.map((across) => (
        <div key={across}>
          {acrossWord(across, row.across) && <p className="text-sm font-medium text-ink">{capitalize(acrossWord(across, row.across)!)}</p>}
          <ul aria-label={`Row ${row.number}${acrossWord(across, row.across) ? `, ${acrossWord(across, row.across)}` : ""}`}>
            {Array.from({ length: row.depth }, (_, index) => index + 1).map((depth) =>
              line(
                here.find((one) => one.across === across && one.depth === depth),
                depthWord(depth, row.depth),
                `${across}-${depth}`,
              ),
            )}
          </ul>
        </div>
      ))}
    </div>
  );
}
