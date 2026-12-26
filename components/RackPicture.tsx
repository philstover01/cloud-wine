"use client";

import { useEffect, useRef, useState } from "react";
import {
  type LayoutRow,
  type LayoutSection,
  type Occupant,
  type Position,
  acrossWord,
  depthWord,
  placeIsFree,
  rowCapacity,
  slotWords,
} from "@/lib/cabinet/layout";
import type { PlaceLook } from "@/lib/cabinet/walk";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky";

const LOOK_WORDS: Record<PlaceLook, string> = {
  filled: "holds a bottle",
  current: "you are here",
  skipped: "skipped",
  open: "empty",
};

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** The dot itself. Each look has its own shape, so none is told by color alone. */
function Dot({ look }: { look: PlaceLook }) {
  if (look === "filled") return <span aria-hidden className="h-6 w-6 rounded-full bg-burgundy" />;
  if (look === "current") {
    return (
      <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-sky bg-white">
        <span className="h-3 w-3 rounded-full bg-sky" />
      </span>
    );
  }
  if (look === "skipped") return <span aria-hidden className="h-6 w-6 rounded-full border-2 border-ink/50 bg-transparent" />;
  return <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-ink/40" />;
}

/** Keeps the marked child of a scrolling box in the middle of it, without moving the page. */
function useCentered<T extends HTMLElement>(mark: unknown) {
  const box = useRef<T>(null);
  useEffect(() => {
    const outer = box.current;
    const inner = outer?.querySelector<HTMLElement>("[aria-current]");
    if (!outer || !inner) return;
    outer.scrollTop = inner.offsetTop - (outer.clientHeight - inner.offsetHeight) / 2;
    outer.scrollLeft = inner.offsetLeft - (outer.clientWidth - inner.offsetWidth) / 2;
  }, [mark]);
  return box;
}

type RowPictureProps = {
  row: LayoutRow;
  /** How each place looks: filled, the current one, skipped, or not reached. */
  look: (place: Position) => PlaceLook;
  /** Goes to a place. A filled one cannot be picked. */
  onPick: (place: Position) => void;
  /** How many bottles the row holds, for a bin. */
  held: number;
};

/** One row as dots: its sides across, front to back downward. Tap a dot to go there. */
export function RowPicture({ row, look, onPick, held }: RowPictureProps) {
  const places = Array.from({ length: row.depth }, (_, d) =>
    Array.from({ length: row.across }, (_, a): Position => ({ rowId: row.id, across: a + 1, depth: d + 1 })),
  );
  const current = row.bin === null ? places.flat().find((place) => look(place) === "current") : undefined;
  const box = useCentered<HTMLDivElement>(current ? `${row.id}:${current.across}:${current.depth}` : row.id);

  if (row.bin !== null) {
    return (
      <p className="flex-1 text-base text-ink tabular-nums">
        A bin: {held} of {row.bin} bottles
      </p>
    );
  }
  return (
    <div ref={box} role="group" aria-label={`Places in row ${row.number}`} className="relative max-h-full min-w-0 flex-1 overflow-auto">
      <div
        className="grid items-center"
        style={{ gridTemplateColumns: `${row.depth > 1 ? "auto " : ""}repeat(${row.across}, minmax(2.75rem, 1fr))` }}
      >
        {row.across > 1 && (
          <>
            {row.depth > 1 && <span />}
            {places[0].map((place) => (
              <span key={place.across} aria-hidden className="truncate text-center text-sm text-ink/80">
                {capital((acrossWord(place.across!, row.across) ?? "").replace(/^slot /, "").replace(/ side$/, ""))}
              </span>
            ))}
          </>
        )}
        {places.map((side, index) => [
          row.depth > 1 && (
            <span key={`depth-${index}`} aria-hidden className="pr-2 text-sm text-ink/80">
              {capital((depthWord(index + 1, row.depth) ?? "").replace(/ back$/, ""))}
            </span>
          ),
          ...side.map((place) => {
            const how = look(place);
            return (
              <button
                key={`${place.across}-${place.depth}`}
                type="button"
                disabled={how === "filled"}
                aria-current={how === "current" ? "true" : undefined}
                aria-label={`${capital(slotWords(row, place)) || `Row ${row.number}`}: ${LOOK_WORDS[how]}`}
                onClick={() => onPick(place)}
                className={`flex h-11 min-w-11 items-center justify-center rounded-card ${FOCUS}`}
              >
                <Dot look={how} />
              </button>
            );
          }),
        ])}
      </div>
    </div>
  );
}

type RowColumnProps = {
  rows: readonly LayoutRow[];
  currentRowId: number;
  heldIn: (row: LayoutRow) => number;
  /** Goes to the first free place of a row. A full row cannot be picked. */
  onPick: (row: LayoutRow) => void;
};

/** The rack's rows as a thin column, top row first, with the current one marked. It scrolls by itself. */
export function RowColumn({ rows, currentRowId, heldIn, onPick }: RowColumnProps) {
  const box = useCentered<HTMLOListElement>(currentRowId);
  return (
    <ol
      ref={box}
      aria-label="Rows in this rack"
      className="relative max-h-full w-28 shrink-0 overflow-y-auto rounded-card border border-mist bg-white"
    >
      {rows.map((row) => {
        const held = heldIn(row);
        const here = row.id === currentRowId;
        return (
          <li key={row.id} className="border-b border-mist last:border-b-0">
            <button
              type="button"
              disabled={!here && held >= rowCapacity(row)}
              aria-current={here ? "true" : undefined}
              aria-label={`Row ${row.number}, ${held} of ${rowCapacity(row)} filled`}
              onClick={() => onPick(row)}
              className={`flex h-11 w-full items-center justify-between border-l-4 px-2 text-sm text-ink tabular-nums ${FOCUS} ${
                here ? "border-l-sky bg-canvas font-semibold" : "border-l-transparent"
              }`}
            >
              <span>Row {row.number}</span>
              <span className="text-ink/80">
                {held}/{rowCapacity(row)}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

type RackPlacesProps = {
  section: LayoutSection;
  occupants: readonly Occupant[];
  busy?: boolean;
  /** Called with the free place that was tapped. */
  onPick: (place: Position) => void;
};

/**
 * A whole rack, a line for each row, with a dot for every place: each side
 * front to back. A free place is one tap; a filled one cannot be tapped.
 */
export function RackPlaces({ section, occupants, busy, onPick }: RackPlacesProps) {
  // Marked at once, so a tap is seen to land while it is being saved.
  const [tapped, setTapped] = useState<Position | null>(null);
  return (
    <ol aria-label={`Places in ${section.name}`} className="flex flex-col overflow-hidden rounded-card border border-mist bg-white">
      {section.rows.map((row) => {
        const held = occupants.filter((one) => one.rowId === row.id).length;
        return (
          <li key={row.id} className="flex items-center gap-1 border-b border-mist py-0.5 pl-2 last:border-b-0">
            <span className="w-13 shrink-0 text-sm font-medium text-ink tabular-nums">Row {row.number}</span>
            {row.bin !== null ? (
              <button
                type="button"
                disabled={busy || held >= row.bin}
                aria-label={`Row ${row.number}, bin: ${held} of ${row.bin} bottles`}
                onClick={() => onPick({ rowId: row.id, across: null, depth: null })}
                className={`flex min-h-11 flex-1 items-center px-2 text-left text-sm text-ink disabled:text-ink/60 ${FOCUS}`}
              >
                Bin, {held} of {row.bin}
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
                {Array.from({ length: row.across }, (_, a) => (
                  <div key={a} className={`flex ${a > 0 ? "border-l border-mist" : ""}`}>
                    {Array.from({ length: row.depth }, (_, d) => {
                      const place: Position = { rowId: row.id, across: a + 1, depth: d + 1 };
                      const free = placeIsFree(row, place, occupants);
                      const words = slotWords(row, place);
                      const saving = busy && tapped?.rowId === row.id && tapped.across === place.across && tapped.depth === place.depth;
                      return (
                        <button
                          key={d}
                          type="button"
                          disabled={busy || !free}
                          aria-label={`Row ${row.number}${words ? `, ${words}` : ""}: ${free ? "free" : "holds a bottle"}`}
                          onClick={() => {
                            setTapped(place);
                            onPick(place);
                          }}
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-card active:bg-mist/40 ${FOCUS}`}
                        >
                          <Dot look={!free ? "filled" : saving ? "current" : "skipped"} />
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
