"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { INPUT } from "@/components/WineFields";
import {
  type CabinetPicture,
  LIMITS,
  type LayoutSection,
  type RowShape,
  SECTION_EXAMPLES,
  buildRows,
  describeRows,
  sectionCapacity,
  shapeWords,
} from "@/lib/cabinet/layout";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY = `flex min-h-12 w-full items-center justify-center rounded-card bg-burgundy px-4 text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
const SECONDARY = `flex min-h-12 w-full items-center justify-center rounded-card border border-mist bg-white px-4 text-base font-medium text-burgundy active:bg-mist/40 disabled:opacity-60 ${FOCUS}`;
const SMALL = `flex min-h-11 items-center px-1 text-sm text-sky underline underline-offset-2 disabled:opacity-60 ${FOCUS}`;
const SELECT = `${INPUT} px-2`;

const DID_NOT_SAVE = "That did not save. Try again.";

type Reply = { error?: string; bottles?: number; fields?: Record<string, string> } | null;

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; status: number; reply: Reply }> {
  try {
    const response = await fetch(url, {
      method,
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    return { ok: response.ok, status: response.status, reply: (await response.json().catch(() => null)) as Reply };
  } catch {
    return { ok: false, status: 0, reply: { error: DID_NOT_SAVE } };
  }
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** The rows' shapes, sent as the routes take them. */
const rowsBody = (rows: RowShape[]) => rows.map((row) => (row.bin !== null ? { bin: row.bin } : { across: row.across, depth: row.depth }));

/**
 * Setting up the cabinet, once: name the cabinet, then add its racks or
 * shelves left to right. A rack is a number of rows, most of them alike; tap
 * the row numbers that differ (the short ones, say) and say what they hold.
 * The ready-made examples do a peg rack of 19 rows of 6 and 2 of 3 in one tap.
 */
export function CabinetSetup({ picture }: { picture: CabinetPicture }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [newName, setNewName] = useState(picture.cabinets.length === 0 ? "Wine cabinet" : "");
  const [nameError, setNameError] = useState<string | null>(null);
  // Which form is open: a new rack in a cabinet, or a rack being changed.
  const [editing, setEditing] = useState<{ cabinetId: number; section: LayoutSection | null } | null>(null);
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  // A removal that needs a second tap because bottles sit there.
  const [confirm, setConfirm] = useState<{ url: string; words: string } | null>(null);

  async function run(work: () => Promise<boolean>) {
    setBusy(true);
    setNotice(null);
    try {
      if (await work()) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const addCabinet = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { ok, reply } = await send("/api/cabinet", "POST", { name: newName });
      setNameError(ok ? null : (reply?.fields?.name ?? reply?.error ?? DID_NOT_SAVE));
      if (ok) setNotice("Cabinet added. Now add its racks or shelves, left to right.");
      return ok;
    });
  };

  const rename = (event: FormEvent) => {
    event.preventDefault();
    if (!renaming) return;
    void run(async () => {
      const { ok, reply } = await send(`/api/cabinet/${renaming.id}`, "PATCH", { name: renaming.name });
      if (!ok) setNotice(reply?.error ?? DID_NOT_SAVE);
      else setRenaming(null);
      return ok;
    });
  };

  const remove = (url: string) =>
    void run(async () => {
      const { ok, status, reply } = await send(url, "DELETE");
      if (status === 409) {
        setConfirm({ url: `${url}?confirm=1`, words: reply?.error ?? "Bottles sit here." });
        return false;
      }
      if (!ok) setNotice(reply?.error ?? DID_NOT_SAVE);
      else {
        setConfirm(null);
        setNotice("Removed.");
      }
      return ok;
    });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink/80">
        Racks are counted left to right as you face them, rows from the top down starting at 1, and sides left and right of
        the middle. Depth counts from the front.
      </p>

      {picture.cabinets.map((cabinet) => (
        <section key={cabinet.id} aria-label={cabinet.name} className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4">
          {renaming?.id === cabinet.id ? (
            <form onSubmit={rename} className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-sm font-medium text-ink">
                Cabinet name
                <input value={renaming.name} maxLength={LIMITS.name} onChange={(event) => setRenaming({ ...renaming, name: event.target.value })} className={INPUT} />
              </label>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className={PRIMARY}>
                  Save
                </button>
                <button type="button" disabled={busy} onClick={() => setRenaming(null)} className={SECONDARY}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-burgundy">{cabinet.name}</h2>
              <span className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => setRenaming({ id: cabinet.id, name: cabinet.name })} className={SMALL}>
                  Rename
                </button>
                <button type="button" disabled={busy} onClick={() => remove(`/api/cabinet/${cabinet.id}`)} className={SMALL}>
                  Remove <span className="sr-only">{cabinet.name}</span>
                </button>
              </span>
            </div>
          )}

          {cabinet.sections.length === 0 && <p className="text-sm text-ink/80">No racks or shelves yet.</p>}
          <ol className="flex flex-col">
            {cabinet.sections.map((section, index) => (
              <li key={section.id} className="flex flex-col border-b border-mist py-2 last:border-b-0">
                {editing?.section?.id === section.id ? (
                  <SectionForm
                    key={section.id}
                    initial={section}
                    busy={busy}
                    onCancel={() => setEditing(null)}
                    onSave={(name, rows) =>
                      run(async () => {
                        const { ok, reply } = await send(`/api/cabinet/sections/${section.id}`, "PUT", { name, rows: rowsBody(rows) });
                        if (!ok) setNotice(reply?.error ?? DID_NOT_SAVE);
                        else {
                          setEditing(null);
                          setNotice(`${name} saved.`);
                        }
                        return ok;
                      })
                    }
                  />
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block text-base font-medium text-ink">
                        <span className="sr-only">{index + 1}. </span>
                        {section.name}
                      </span>
                      <span className="block text-sm text-ink/80 tabular-nums">
                        {section.rows.length === 1 ? "1 row" : `${section.rows.length} rows`}, {sectionCapacity(section)} bottles
                      </span>
                    </span>
                    <span className="flex shrink-0 gap-2">
                      <button type="button" disabled={busy} onClick={() => setEditing({ cabinetId: cabinet.id, section })} className={SMALL}>
                        Change <span className="sr-only">{section.name}</span>
                      </button>
                      <button type="button" disabled={busy} onClick={() => remove(`/api/cabinet/sections/${section.id}`)} className={SMALL}>
                        Remove <span className="sr-only">{section.name}</span>
                      </button>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ol>

          {editing?.cabinetId === cabinet.id && editing.section === null ? (
            <SectionForm
              initial={null}
              suggestedName={
                ["Left rack", "Middle rack", "Right rack"].find((name) => !cabinet.sections.some((section) => section.name === name)) ??
                `Rack ${cabinet.sections.length + 1}`
              }
              busy={busy}
              onCancel={() => setEditing(null)}
              onSave={(name, rows) =>
                run(async () => {
                  const { ok, reply } = await send(`/api/cabinet/${cabinet.id}/sections`, "POST", { name, rows: rowsBody(rows) });
                  if (!ok) setNotice(reply?.error ?? DID_NOT_SAVE);
                  else {
                    setEditing(null);
                    setNotice(`${name} added.`);
                  }
                  return ok;
                })
              }
            />
          ) : (
            <button type="button" disabled={busy} onClick={() => setEditing({ cabinetId: cabinet.id, section: null })} className={SECONDARY}>
              Add a rack or shelf
            </button>
          )}
        </section>
      ))}

      <div role="status" className="flex flex-col gap-2 empty:hidden">
        {confirm && (
          <div className="flex flex-col gap-2 rounded-card border border-burgundy/40 bg-white p-3">
            <p className="text-sm text-ink">{confirm.words}</p>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => remove(confirm.url)} className={PRIMARY}>
                Remove anyway
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirm(null)} className={SECONDARY}>
                Keep it
              </button>
            </div>
          </div>
        )}
        {notice && <p className="text-sm font-medium text-ink">{notice}</p>}
      </div>

      <form onSubmit={addCabinet} className="flex flex-col gap-2 rounded-card border border-mist bg-white p-4">
        <h2 className="text-base font-semibold text-ink">{picture.cabinets.length === 0 ? "Name your cabinet" : "Add another cabinet"}</h2>
        <label className="flex flex-col gap-1 text-sm font-medium text-ink">
          Cabinet name
          <input
            value={newName}
            maxLength={LIMITS.name}
            aria-invalid={nameError ? true : undefined}
            onChange={(event) => setNewName(event.target.value)}
            className={INPUT}
          />
        </label>
        {nameError && <p className="text-sm font-medium text-burgundy">{nameError}</p>}
        <button type="submit" disabled={busy} className={picture.cabinets.length === 0 ? PRIMARY : SECONDARY}>
          Add the cabinet
        </button>
      </form>
    </div>
  );
}

/** What one kind of row holds: slots across and deep, or a bin. */
function ShapeFields({ legend, shape, onChange }: { legend: string; shape: RowShape; onChange: (shape: RowShape) => void }) {
  const bin = shape.bin !== null;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1 text-sm font-medium text-ink">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-xs text-ink/80">
          Kind
          <select
            value={bin ? "bin" : "slots"}
            onChange={(event) => onChange(event.target.value === "bin" ? { across: 1, depth: 1, bin: 12 } : { across: 2, depth: 3, bin: null })}
            className={SELECT}
          >
            <option value="slots">Slots</option>
            <option value="bin">A bin</option>
          </select>
        </label>
        {bin ? (
          <label className="col-span-2 flex flex-col gap-1 text-xs text-ink/80">
            Bottles it holds
            <select value={shape.bin ?? 12} onChange={(event) => onChange({ ...shape, bin: Number(event.target.value) })} className={SELECT}>
              {range(1, LIMITS.bin).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-xs text-ink/80">
              Across
              <select value={shape.across} onChange={(event) => onChange({ ...shape, across: Number(event.target.value) })} className={SELECT}>
                {range(1, LIMITS.across).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink/80">
              Deep
              <select value={shape.depth} onChange={(event) => onChange({ ...shape, depth: Number(event.target.value) })} className={SELECT}>
                {range(1, LIMITS.depth).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      <p className="text-sm text-ink/80">{shapeWords(shape)} a row</p>
    </fieldset>
  );
}

const SHORT_ROW: RowShape = { across: 1, depth: 3, bin: null };

/** Adding or changing one rack: its name and its rows. */
function SectionForm({
  initial,
  suggestedName,
  busy,
  onSave,
  onCancel,
}: {
  initial: LayoutSection | null;
  suggestedName?: string;
  busy: boolean;
  onSave: (name: string, rows: RowShape[]) => void;
  onCancel: () => void;
}) {
  const start = initial ? describeRows(initial.rows) : null;
  const [name, setName] = useState(initial?.name ?? suggestedName ?? "Rack");
  const [count, setCount] = useState(initial?.rows.length ?? 10);
  const [usual, setUsual] = useState<RowShape>(start?.usual ?? { across: 2, depth: 3, bin: null });
  const [alt, setAlt] = useState<RowShape>(start ? ([...start.different.values()][0] ?? SHORT_ROW) : SHORT_ROW);
  const [marked, setMarked] = useState<Set<number>>(new Set(start ? start.different.keys() : []));

  const rows = buildRows(count, usual, new Map([...marked].filter((n) => n <= count).map((n) => [n, alt])));
  const capacity = sectionCapacity({ rows });
  const differing = [...marked].filter((n) => n <= count).sort((a, b) => a - b);

  function applyExample(index: number) {
    const example = SECTION_EXAMPLES[index];
    const described = describeRows(example.rows);
    setCount(example.rows.length);
    setUsual(described.usual);
    setAlt([...described.different.values()][0] ?? SHORT_ROW);
    setMarked(new Set(described.different.keys()));
    if (!initial && (name === suggestedName || !name.trim())) setName(suggestedName ?? example.name);
  }

  const toggle = (n: number) =>
    setMarked((all) => {
      const next = new Set(all);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  return (
    <form
      aria-label={initial ? `Change ${initial.name}` : "A new rack or shelf"}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(name, rows);
      }}
      className="flex flex-col gap-3 rounded-card border border-mist bg-canvas p-3"
    >
      <label className="flex flex-col gap-1 text-sm font-medium text-ink">
        Name
        <input value={name} maxLength={LIMITS.name} onChange={(event) => setName(event.target.value)} className={INPUT} />
      </label>

      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-ink">Start from an example</p>
        <div className="flex flex-col gap-1">
          {SECTION_EXAMPLES.map((example, index) => (
            <button
              key={example.label}
              type="button"
              onClick={() => applyExample(index)}
              className={`min-h-11 rounded-card border border-mist bg-white px-3 text-left text-sm text-ink active:bg-mist/40 ${FOCUS}`}
            >
              {example.label}
            </button>
          ))}
        </div>
      </div>

      <label className="flex flex-col gap-1 text-sm font-medium text-ink">
        Rows, from the top
        <select value={count} onChange={(event) => setCount(Number(event.target.value))} className={SELECT}>
          {range(1, LIMITS.rows).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? "1 row" : `${n} rows`}
            </option>
          ))}
        </select>
      </label>

      <ShapeFields legend="Most rows hold" shape={usual} onChange={setUsual} />

      <fieldset className="flex flex-col gap-2">
        <legend className="pb-1 text-sm font-medium text-ink">Rows that hold something else</legend>
        <p className="text-sm text-ink/80">Tap the rows that differ, like the short ones at the bottom.</p>
        <div className="grid grid-cols-7 gap-1.5">
          {range(1, count).map((n) => {
            const on = marked.has(n);
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                aria-label={`Row ${n}`}
                onClick={() => toggle(n)}
                className={`flex min-h-11 items-center justify-center rounded-lg border text-sm font-medium tabular-nums ${FOCUS} ${
                  on ? "border-burgundy bg-burgundy text-canvas" : "border-mist bg-white text-ink"
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>
        {differing.length > 0 && (
          <ShapeFields legend={differing.length === 1 ? `Row ${differing[0]} holds` : `Rows ${differing.join(", ")} hold`} shape={alt} onChange={setAlt} />
        )}
      </fieldset>

      <p className="text-sm font-medium text-ink tabular-nums">
        {count === 1 ? "1 row" : `${count} rows`}, {capacity} bottles in all
      </p>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={PRIMARY}>
          Save
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={SECONDARY}>
          Cancel
        </button>
      </div>
    </form>
  );
}
