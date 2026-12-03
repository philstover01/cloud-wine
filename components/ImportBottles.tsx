"use client";

import Link from "next/link";
import { type ChangeEvent, useState } from "react";
import {
  type ImportField,
  type ImportSource,
  MAX_IMPORT_CHARACTERS,
  SOURCE_NAMES,
  type SkippedRow,
  decodeImportBytes,
} from "@/lib/import/read";

type ReportedWine = {
  label: string;
  quantity: number;
  rows: number[];
  listed: { wineId: number; bottlesInCellar: number } | null;
};
type Report = {
  source: ImportSource;
  columns: { field: ImportField; heading: string }[];
  wines: ReportedWine[];
  skipped: SkippedRow[];
  saved?: { newWines: number; bottles: number; leftAlone: number };
};

const FAILED = "That did not work. Try again.";
const TOO_BIG = "This file is too big to bring in at once. Split it and bring in each part.";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY = `flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
const QUIET = `mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2 ${FOCUS}`;
const CARD = "flex flex-col gap-2 rounded-card border border-mist bg-white p-4";

/** What each field is called on screen. */
const FIELD_NAMES: Record<ImportField, string> = {
  producer: "Producer",
  name: "Wine",
  vintage: "Vintage",
  quantity: "Bottles",
  appellation: "Appellation",
  region: "Region",
  country: "Country",
  grapes: "Grapes",
  colour: "Colour",
  type: "Colour and style",
  category: "Style",
  designation: "Wine, when the name is only the producer",
  vineyard: "Wine, when the name is only the producer",
};

const bottlesOf = (count: number) => (count === 1 ? "1 bottle" : `${count.toLocaleString("en")} bottles`);
const winesOf = (count: number) => (count === 1 ? "1 wine" : `${count.toLocaleString("en")} wines`);
const sum = (wines: readonly ReportedWine[]) => wines.reduce((total, wine) => total + wine.quantity, 0);

/** Long lists stay folded so the button is never far away. */
function Folded({ summary, children }: { summary: string; children: React.ReactNode }) {
  return (
    <details className="text-sm text-ink/80">
      <summary className={`flex min-h-11 cursor-pointer items-center text-sky underline underline-offset-2 ${FOCUS}`}>{summary}</summary>
      {children}
    </details>
  );
}

/** Bring in a cellar kept in another app: choose its CSV file, look over what was read, then add it. */
export function ImportBottles() {
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [addToListed, setAddToListed] = useState(false);
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function send(fileText: string, save: boolean): Promise<Report> {
    const response = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: fileText, save, addToListed: save && addToListed }),
    });
    const result = (await response.json().catch(() => null)) as (Partial<Report> & { error?: string }) | null;
    if (!response.ok || !result || !Array.isArray(result.wines)) throw new Error(result?.error ?? FAILED);
    return result as Report;
  }

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setReport(null);
    setText(null);
    setNotice(null);
    setAddToListed(false);
    setFileName(file.name);
    setBusy("reading");
    try {
      const fileText = decodeImportBytes(await file.arrayBuffer());
      if (fileText.length > MAX_IMPORT_CHARACTERS) throw new Error(TOO_BIG);
      setReport(await send(fileText, false));
      setText(fileText);
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : FAILED);
    } finally {
      setBusy(null);
      // So choosing the same file again (after fixing it) is noticed.
      event.target.value = "";
    }
  }

  async function save() {
    if (text === null) return;
    setNotice(null);
    setBusy("saving");
    try {
      setReport(await send(text, true));
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : FAILED);
    } finally {
      setBusy(null);
    }
  }

  if (report?.saved) {
    const { saved } = report;
    return (
      <section className="flex flex-col gap-5 pb-10 text-center" aria-live="polite">
        <h1 className="text-2xl font-semibold text-burgundy">{saved.bottles === 0 ? "Nothing new to add" : "Added to the cellar"}</h1>
        <p className="text-base text-ink">
          {saved.bottles === 0
            ? "Every wine in this file is already on your list."
            : `${bottlesOf(saved.bottles)} added, ${winesOf(saved.newWines)} new to the list.`}
        </p>
        {saved.newWines > 0 && (
          <p className="text-base text-ink/80">Drinking windows for the new wines are being worked out. This can take a while for a big cellar.</p>
        )}
        {saved.leftAlone > 0 && saved.bottles > 0 && (
          <p className="text-base text-ink/80">{winesOf(saved.leftAlone)} already on your list left as they were.</p>
        )}
        <Link href="/" className={PRIMARY}>
          See the cellar
        </Link>
      </section>
    );
  }

  const fresh = report?.wines.filter((wine) => !wine.listed) ?? [];
  const listed = report?.wines.filter((wine) => wine.listed) ?? [];
  const toAdd = addToListed ? [...fresh, ...listed] : fresh;

  return (
    <div className="flex flex-col gap-4 pb-10">
      <h1 className="text-center text-2xl font-semibold text-burgundy">Bring in a cellar</h1>
      <p className="text-center text-sm text-ink/80">
        Kept your wines in CellarTracker or InVintory? Export your cellar there as a CSV file, then choose the file here. Nothing is added
        until you have looked it over.
      </p>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink">CSV file</span>
        <input
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          onChange={choose}
          disabled={busy !== null}
          className={`min-h-12 w-full rounded-card border border-mist bg-white text-sm text-ink file:mr-3 file:min-h-12 file:border-0 file:bg-mist/50 file:px-4 file:text-sm file:font-medium file:text-burgundy ${FOCUS}`}
        />
      </label>

      <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
        {busy === "reading" ? "Reading the file…" : busy === "saving" ? "Adding to the cellar…" : notice}
      </p>

      {report && (
        <>
          <section aria-labelledby="import-found" className={CARD}>
            <h2 id="import-found" className="text-base font-semibold text-ink">
              {fileName ? `In ${fileName}` : "In this file"}
            </h2>
            <p className="text-base text-ink">
              {report.wines.length === 0
                ? "No wines could be read from this file."
                : `${winesOf(report.wines.length)}, ${bottlesOf(sum(report.wines))}.`}{" "}
              <span className="text-ink/80">
                {report.source === "other" ? "Read by its column headings." : `Read as a ${SOURCE_NAMES[report.source]} export.`}
              </span>
            </p>
            <Folded summary="How the columns were read">
              <ul className="flex flex-col gap-1 pb-2">
                {report.columns.map((column) => (
                  <li key={column.field}>
                    &ldquo;{column.heading}&rdquo; as {FIELD_NAMES[column.field].toLowerCase()}
                  </li>
                ))}
              </ul>
              <p className="pb-2">Other columns are not brought in.</p>
            </Folded>
          </section>

          {fresh.length > 0 && (
            <section aria-labelledby="import-new" className={CARD}>
              <h2 id="import-new" className="text-base font-semibold text-ink">
                New to your list: {winesOf(fresh.length)}, {bottlesOf(sum(fresh))}
              </h2>
              <Folded summary="Show them">
                <WineList wines={fresh} />
              </Folded>
            </section>
          )}

          {listed.length > 0 && (
            <section aria-labelledby="import-listed" className={CARD}>
              <h2 id="import-listed" className="text-base font-semibold text-ink">
                Already on your list: {winesOf(listed.length)}
              </h2>
              <p className="text-sm text-ink/80">
                These have the same producer, wine and vintage as a wine you already have, so they are left as they are.
              </p>
              <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={addToListed}
                  onChange={(event) => setAddToListed(event.target.checked)}
                  disabled={busy !== null}
                  className="size-5 accent-burgundy"
                />
                Add their {bottlesOf(sum(listed))} as well
              </label>
              <Folded summary="Show them">
                <ul className="flex flex-col gap-2 pb-2">
                  {listed.map((wine) => (
                    <li key={wine.rows[0]}>
                      <span className="text-ink">{wine.label}</span>
                      <br />
                      <span className="tabular-nums">
                        {bottlesOf(wine.quantity)} in the file, {wine.listed?.bottlesInCellar ?? 0} in your cellar
                      </span>
                    </li>
                  ))}
                </ul>
              </Folded>
            </section>
          )}

          {report.skipped.length > 0 && (
            <section aria-labelledby="import-skipped" className={CARD}>
              <h2 id="import-skipped" className="text-base font-semibold text-ink">
                Left out: {report.skipped.length === 1 ? "1 row" : `${report.skipped.length} rows`}
              </h2>
              <p className="text-sm text-ink/80">These rows could not be read. Add them by hand, or fix the file and choose it again.</p>
              <Folded summary="Show them">
                <ul className="flex flex-col gap-2 pb-2">
                  {report.skipped.map((row) => (
                    <li key={row.row}>
                      <span className="text-ink">
                        <span className="tabular-nums">Row {row.row}</span>: {row.label}
                      </span>
                      <br />
                      {row.reason}
                    </li>
                  ))}
                </ul>
              </Folded>
            </section>
          )}

          {toAdd.length > 0 ? (
            <button type="button" className={PRIMARY} onClick={save} disabled={busy !== null}>
              Add {bottlesOf(sum(toAdd))} to the cellar
            </button>
          ) : (
            <p className="text-center text-base text-ink/80">There is nothing new to add from this file.</p>
          )}
        </>
      )}

      <Link href="/" className={QUIET}>
        {report ? "Not now" : "Back to the cellar"}
      </Link>
    </div>
  );
}

function WineList({ wines }: { wines: readonly ReportedWine[] }) {
  return (
    <ul className="flex flex-col gap-1 pb-2">
      {wines.map((wine) => (
        <li key={wine.rows[0]} className="flex justify-between gap-3">
          <span className="text-ink">{wine.label}</span>
          <span className="shrink-0 tabular-nums">{bottlesOf(wine.quantity)}</span>
        </li>
      ))}
    </ul>
  );
}
