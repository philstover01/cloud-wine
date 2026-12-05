"use client";

import { useEffect, useMemo, useState } from "react";
import { StatusDot } from "@/components/StatusChip";
import {
  type CabinetPicture,
  type LayoutRow,
  type LayoutSection,
  type Position,
  type RunStop,
  type Slot,
  acrossWord,
  depthWord,
  placeAddress,
  placeIsFree,
  rowCapacity,
  rowSlots,
  suggestedSlot,
} from "@/lib/cabinet/layout";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
export const PICKER_PRIMARY = `flex min-h-12 w-full items-center justify-center rounded-card bg-burgundy px-4 text-center text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
export const PICKER_QUIET = `flex min-h-11 items-center text-sm text-sky underline underline-offset-2 disabled:opacity-60 ${FOCUS}`;

/**
 * Reads the cabinets and who is where. Starts from `initial` when the page
 * already has it; with `enabled` false it waits (the wine page asks only once
 * a picker opens).
 */
export function useCabinetPicture(initial?: CabinetPicture | null, enabled = true) {
  const [picture, setPicture] = useState<CabinetPicture | null>(initial ?? null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState(-1);
  const wanted = enabled && loaded !== version && !(initial && version === 0);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    fetch("/api/cabinet")
      .then((response) => (response.ok ? (response.json() as Promise<CabinetPicture>) : Promise.reject(new Error())))
      .then((read) => {
        if (!live) return;
        setPicture(read);
        setFailed(false);
        setLoaded(version);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [wanted, version]);
  return { picture, failed, reload: () => setVersion((v) => v + 1) };
}

/** Sends a bottle to a place. Resolves to the place's words, or throws with words to show. */
export async function sendToPlace(bottleId: number, position: Position): Promise<string> {
  const response = await fetch(`/api/bottles/${bottleId}/place`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(position),
  });
  const reply = (await response.json().catch(() => null)) as { place?: { address: string }; error?: string } | null;
  if (!response.ok || !reply?.place) throw new Error(reply?.error ?? "That did not save. Try again.");
  return reply.place.address;
}

/** Several bottles added together, from one chosen place on (`POST /api/bottles/places`). */
export async function sendRunToPlaces(
  bottleIds: number[],
  position: Position,
): Promise<{ placed: { bottleId: number; position: Position; address: string }[]; stopped: RunStop | null; rowNumber: number }> {
  const response = await fetch("/api/bottles/places", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bottleIds, ...position }),
  });
  const reply = (await response.json().catch(() => null)) as {
    placed?: { bottleId: number; position: Position; address: string }[];
    stopped?: RunStop | null;
    rowNumber?: number;
    error?: string;
  } | null;
  if (!response.ok || !Array.isArray(reply?.placed)) throw new Error(reply?.error ?? "That did not save. Try again.");
  return { placed: reply.placed, stopped: reply.stopped ?? null, rowNumber: reply.rowNumber ?? 0 };
}

type Where = { section: LayoutSection; cabinet: string | null };

/** Every section with the name of its cabinet when there is more than one cabinet. */
export function sectionsOf(picture: CabinetPicture): Where[] {
  const named = picture.cabinets.length > 1;
  return picture.cabinets.flatMap((cabinet) => cabinet.sections.map((section) => ({ section, cabinet: named ? cabinet.name : null })));
}

const sameSlot = (a: Slot, b: Slot) => a.across === b.across && a.depth === b.depth;

type PlacePickerProps = {
  picture: CabinetPicture;
  bottleId: number;
  wineId: number;
  /** Where the picker opens: the bottle's place now, or "same shelf, next slot". */
  start?: Position | null;
  /** True when `start` is the next free slot after the last bottle placed. */
  startIsNext?: boolean;
  busy?: boolean;
  /** Called with the chosen place; the caller saves it. */
  onChoose: (position: Position, address: string) => void;
  onCancel?: () => void;
  cancelLabel?: string;
};

/**
 * "Where is it?": pick a rack, a row, then a slot. Taken slots show which wine
 * is there; when the row already holds the same wine the slot behind it is
 * suggested ("behind the others"). Built for a thumb: rows are a tall list of
 * 48px buttons and the slots of a row are a grid of large cells.
 */
export function PlacePicker({ picture, bottleId, wineId, start, startIsNext, busy, onChoose, onCancel, cancelLabel = "Not now" }: PlacePickerProps) {
  const sections = useMemo(() => sectionsOf(picture), [picture]);
  const rowsById = useMemo(() => {
    const map = new Map<number, { row: LayoutRow; where: Where }>();
    for (const where of sections) for (const row of where.section.rows) map.set(row.id, { row, where });
    return map;
  }, [sections]);
  const others = useMemo(() => picture.placed.filter((one) => one.bottleId !== bottleId), [picture, bottleId]);

  const startRow = start ? rowsById.get(start.rowId) : undefined;
  const [sectionId, setSectionId] = useState<number | null>(startRow?.where.section.id ?? sections[0]?.section.id ?? null);
  const [rowId, setRowId] = useState<number | null>(startRow ? startRow.row.id : null);
  const [slot, setSlot] = useState<Slot | null>(startRow && start ? { across: start.across, depth: start.depth } : null);

  const current = sections.find((one) => one.section.id === sectionId) ?? sections[0];
  if (!current) return null;
  const picked = rowId !== null ? rowsById.get(rowId) : undefined;

  function openRow(row: LayoutRow) {
    if (rowId === row.id) {
      setRowId(null);
      setSlot(null);
      return;
    }
    setRowId(row.id);
    setSlot(suggestedSlot(row, others, wineId)?.slot ?? null);
  }

  const suggestion = picked ? suggestedSlot(picked.row, others, wineId) : null;
  const address = picked && slot ? placeAddress({ cabinet: picked.where.cabinet, section: picked.where.section.name, row: picked.row }, slot) : null;

  return (
    <div className="flex flex-col gap-3">
      {sections.length > 1 && (
        <div role="tablist" aria-label="Racks" className="flex gap-2 overflow-x-auto pb-1">
          {sections.map(({ section, cabinet }) => {
            const chosen = section.id === current.section.id;
            return (
              <button
                key={section.id}
                type="button"
                role="tab"
                aria-selected={chosen}
                onClick={() => {
                  setSectionId(section.id);
                  setRowId(null);
                  setSlot(null);
                }}
                className={`min-h-11 shrink-0 rounded-full border px-3 text-sm font-medium ${FOCUS} ${
                  chosen ? "border-sky bg-sky text-white" : "border-mist bg-white text-ink"
                }`}
              >
                {cabinet ? `${cabinet} · ${section.name}` : section.name}
              </button>
            );
          })}
        </div>
      )}

      <ul aria-label={`Rows of ${current.section.name}`} className="flex flex-col overflow-hidden rounded-card border border-mist bg-white">
        {current.section.rows.map((row) => {
          const here = others.filter((one) => one.rowId === row.id);
          const open = row.id === rowId;
          const full = here.length >= rowCapacity(row);
          return (
            <li key={row.id} className="border-b border-mist last:border-b-0">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => openRow(row)}
                className={`flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left ${FOCUS} ${open ? "bg-sky/10" : "active:bg-mist/30"}`}
              >
                <span className="text-base font-medium text-ink">
                  Row {row.number}
                  {row.bin !== null && <span className="font-normal text-ink/80"> · bin</span>}
                </span>
                <span className="text-sm text-ink/80 tabular-nums">
                  <span className="sr-only">, </span>
                  {full ? "Full" : `${here.length} of ${rowCapacity(row)}`}
                  {here.some((one) => one.wineId === wineId) && " · this wine"}
                </span>
              </button>
              {open && (
                <SlotGrid
                  row={row}
                  here={here}
                  chosen={slot}
                  suggested={suggestion?.behind ? suggestion.slot : null}
                  onPick={setSlot}
                />
              )}
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 -mx-1 flex flex-col gap-1 bg-white px-1 pt-2 pb-1">
        {picked && slot && suggestion?.behind && sameSlot(slot, suggestion.slot) && (
          <p className="text-sm text-ink/80">Behind the others of this wine.</p>
        )}
        {picked && slot && startIsNext && start && start.rowId === picked.row.id && sameSlot(slot, start) && !suggestion?.behind && (
          <p className="text-sm text-ink/80">Same shelf, next slot.</p>
        )}
        <button
          type="button"
          disabled={busy || !picked || !slot || !placeIsFree(picked.row, slot, others, bottleId)}
          onClick={() => picked && slot && address && onChoose({ rowId: picked.row.id, ...slot }, address)}
          className={PICKER_PRIMARY}
        >
          {address ? `Put it in ${address}` : "Pick a row, then a place"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={busy} className={`${PICKER_QUIET} self-center`}>
            {cancelLabel}
          </button>
        )}
      </div>
    </div>
  );
}

/** The slots of one row: a column per side, front at the top. */
function SlotGrid({
  row,
  here,
  chosen,
  suggested,
  onPick,
}: {
  row: LayoutRow;
  here: CabinetPicture["placed"];
  chosen: Slot | null;
  suggested: Slot | null;
  onPick: (slot: Slot) => void;
}) {
  if (row.bin !== null) {
    const room = row.bin - here.length;
    return (
      <div className="flex flex-col gap-2 border-t border-mist bg-canvas p-3">
        <p className="text-sm text-ink/80">{room > 0 ? `Room for ${room} more in the bin.` : "The bin is full."}</p>
        {here.length > 0 && (
          <ul className="flex flex-col gap-0.5 text-sm text-ink">
            {here.map((one) => (
              <li key={one.bottleId} className="truncate">
                {one.wine}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  const columns = Array.from({ length: row.across }, (_, index) => index + 1);
  const slots = rowSlots(row);
  return (
    <div className="border-t border-mist bg-canvas p-2">
      <div role="radiogroup" aria-label={`Places in row ${row.number}`} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(row.across, 4)}, minmax(0, 1fr))` }}>
        {columns.map((across) => (
          <div key={across} className="flex flex-col gap-2">
            {acrossWord(across, row.across) && <p className="px-1 text-xs font-medium text-ink/80">{capitalize(acrossWord(across, row.across)!)}</p>}
            {slots
              .filter((one) => one.across === across)
              .map((one) => {
                const holder = here.find((h) => h.across === one.across && h.depth === one.depth);
                const isChosen = chosen !== null && sameSlot(chosen, one);
                const isSuggested = suggested !== null && sameSlot(suggested, one);
                const depth = depthWord(one.depth, row.depth);
                const label = [acrossWord(one.across, row.across), depth].filter(Boolean).join(", ") || `Row ${row.number}`;
                return (
                  <button
                    key={`${one.across}-${one.depth}`}
                    type="button"
                    role="radio"
                    aria-checked={isChosen}
                    disabled={Boolean(holder)}
                    aria-label={holder ? `${label}: ${holder.wine}` : `${label}: free${isSuggested ? ", behind the others" : ""}`}
                    onClick={() => onPick(one)}
                    className={`flex min-h-12 flex-col items-start justify-center rounded-lg border px-2 py-1 text-left ${FOCUS} ${
                      isChosen
                        ? "border-burgundy bg-burgundy text-canvas"
                        : holder
                          ? "border-mist bg-mist/30 text-ink/80"
                          : isSuggested
                            ? "border-sky bg-white text-ink"
                            : "border-mist bg-white text-ink"
                    }`}
                  >
                    <span className="text-xs font-medium">{depth ? capitalize(depth) : "Slot"}</span>
                    <span className="flex w-full min-w-0 items-center gap-1 text-xs">
                      {holder?.status && <StatusDot status={holder.status} />}
                      <span className="truncate">{holder ? holder.wine : isChosen ? "Here" : "Free"}</span>
                    </span>
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
