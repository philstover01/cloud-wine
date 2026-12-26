"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import type { WineDetails } from "@/lib/ai/types";
import { AlreadyInCellar, identityOf, useUnplaced } from "@/components/AlreadyInCellar";
import { PhotoActions } from "@/components/PhotoActions";
import { EMPTY_FORM, type FormValues, WineMainFields, WineMoreFields, toForm, toPayload } from "@/components/WineFields";
import { type ExistingChoice, allotUnplaced, saveWords } from "@/lib/cabinet/unplaced";
import { MAX_RAPID_ADD } from "@/lib/cellar/limits";
import { readLabel } from "@/lib/labels/read";
import { type ReadFailure, TYPE_IT_IN, readFailedWords } from "@/lib/labels/reasons";
import { downscalePhoto } from "@/lib/photos/downscale";
import { discardPhoto, uploadPhoto } from "@/lib/photos/upload";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";
import { PageHeading } from "@/components/PageHeading";
import { PlaceStep } from "@/components/PlaceStep";
import { QuantityField } from "@/components/QuantityField";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

type RapidAddProps = {
  /** Replaced in tests. Shrinks the photo in the browser before upload. */
  prepare?: (file: Blob) => Promise<Blob>;
  /** The wait before the one automatic retry of a failed read. For tests. */
  retryMs?: number;
};

/** Where one photographed bottle has got to. */
type Step = "saving" | "reading" | "read" | "unread" | "failed";

type Shot = {
  /** Stable for the life of the round; the photo id is not known until the upload answers. */
  key: string;
  photoId: string | null;
  step: Step;
  values: FormValues;
  /** Set once the person types in this bottle's form, so a late label read does not overwrite it. */
  edited: boolean;
  errors: WineFieldErrors;
  /** Why the photo did not save. */
  notice: string | null;
  /** Why the label was not read. */
  failure: ReadFailure | null;
  showMore: boolean;
  /** How many bottles this one photo stands for, as typed. */
  count: string;
  countError?: string;
  /** Whether these are bottles already in the cellar with no place, when there are some of the wine. */
  choice: ExistingChoice;
};

type Phase = "shooting" | "checking" | "saving" | "done";

type AddedWine = {
  wineId: number;
  producer: string;
  name: string;
  vintage: number | null;
  added: number;
  /** How many were already in the cellar, so were not added. */
  found?: number;
  bottlesInCellar: number;
};

const STORAGE_KEY = "cloud-wine:rapid-add";
const UPLOAD_FAILED = "That photo did not save. Take it again.";
const SAVE_FAILED = "That did not save. Try again.";
const LOOK_FIRST = "Some of these may already be in the cellar. Check which bottles they are, then save.";

const STEP_WORDS: Record<Step, string> = {
  saving: "Saving…",
  reading: "Reading…",
  read: "Read",
  unread: "Not read",
  failed: "Not saved",
};

const describeAdded = (wine: AddedWine) =>
  [wine.producer, wine.name === wine.producer ? "" : wine.name, wine.vintage ?? "NV"].filter(Boolean).join(" ");

/** What a label was read as, on one line. */
const wineWords = ({ producer, name, vintage, nonVintage }: FormValues) =>
  [producer.trim(), name.trim() === producer.trim() ? "" : name.trim(), nonVintage ? "NV" : vintage.trim()].filter(Boolean).join(" ");

const bottles = (count: number) => (count === 1 ? "1 bottle" : `${count} bottles`);

const PRIMARY =
  "flex min-h-14 w-full items-center justify-center gap-2 rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60";
const SECONDARY =
  "flex min-h-12 w-full items-center justify-center rounded-card border border-mist bg-white px-6 text-base font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60";
const QUIET = "flex min-h-11 items-center px-3 text-sm text-sky underline underline-offset-2";

/** What is kept if the phone reloads the page while the camera is open. */
function remember(shots: Shot[]) {
  try {
    const kept = shots
      .filter((shot) => shot.photoId)
      .map(({ key, photoId, step, values, edited, showMore, count, failure, choice }) => ({ key, photoId, step, values, edited, showMore, count, failure, choice }));
    if (kept.length === 0) window.sessionStorage.removeItem(STORAGE_KEY);
    else window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
  } catch {
    // Private browsing or a full store: the round simply is not kept across a reload.
  }
}

function recall(): Shot[] {
  try {
    const kept: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(kept)) return [];
    return kept
      .filter((one) => one && typeof one.key === "string" && typeof one.photoId === "string" && one.values)
      .slice(0, MAX_RAPID_ADD)
      .map((one) => ({
        key: one.key,
        photoId: one.photoId,
        // A label that did not read, kept with no reason, is simply read again.
        step: one.step === "read" || (one.step === "unread" && one.failure) ? one.step : "reading",
        failure: one.step === "unread" && one.failure ? one.failure : null,
        values: { ...EMPTY_FORM, ...one.values },
        edited: Boolean(one.edited),
        errors: {},
        notice: null,
        showMore: Boolean(one.showMore),
        count: typeof one.count === "string" ? one.count : "1",
        choice: one.choice === "new" ? "new" : "existing",
      }));
  } catch {
    return [];
  }
}

/**
 * Rapid add: photograph several bottles in a row, then check them as a batch.
 * Each label is read in the background while the next photo is taken.
 */
export function RapidAdd({ prepare = downscalePhoto, retryMs }: RapidAddProps) {
  const inputId = useId();
  const [phase, setPhase] = useState<Phase>("shooting");
  const [shots, setShots] = useState<Shot[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [added, setAdded] = useState<AddedWine[]>([]);
  const [newBottles, setNewBottles] = useState<{ bottleId: number; wineId: number; label: string; group: string }[]>([]);
  // Bottles already in the cellar with no place: some of these may be them.
  const unplaced = useUnplaced();
  const nextKey = useRef(0);
  const restored = useRef(false);
  // Labels are read one at a time, in the order photographed, so a real provider is not flooded.
  const reads = useRef<Promise<void>>(Promise.resolve());

  // The photo each bottle has now (null while its first is saving). A bottle that was removed is not
  // here, and an answer about a photo that was replaced since is told apart by its id.
  const current = useRef(new Map<string, string | null>());

  const change = useCallback((key: string, update: (shot: Shot) => Shot) => {
    setShots((all) => all.map((shot) => (shot.key === key ? update(shot) : shot)));
  }, []);

  const queueRead = useCallback(
    (key: string, photoId: string) => {
      reads.current = reads.current.then(async () => {
        const wanted = () => current.current.get(key) === photoId;
        // Removed or taken again while it waited its turn.
        if (!wanted()) return;
        const read = await readLabel(photoId, { retryMs });
        if (!wanted()) return;
        change(key, (shot) =>
          read.ok
            ? { ...shot, step: "read", failure: null, values: shot.edited ? shot.values : toForm(read.details) }
            : { ...shot, step: "unread", failure: read.failure },
        );
      });
    },
    [change, retryMs],
  );

  // Pick the round back up if the phone reloaded the page while the camera was open.
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const kept = recall();
    if (kept.length === 0) return;
    nextKey.current = kept.length;
    kept.forEach((shot, index) => current.current.set(`kept-${index}`, shot.photoId));
    // Storage is only readable in the browser, so the kept round comes in just after the first render.
    queueMicrotask(() => {
      setShots(kept.map((shot, index) => ({ ...shot, key: `kept-${index}` })));
      kept.forEach((shot, index) => {
        if (shot.step === "reading" && shot.photoId) queueRead(`kept-${index}`, shot.photoId);
      });
    });
  }, [queueRead]);

  useEffect(() => {
    if (restored.current && phase !== "done") remember(shots);
  }, [shots, phase]);

  /** Saves a photo for a bottle, in place of the one it had if there was one, then reads its label. */
  async function store(key: string, file: File) {
    const before = current.current.get(key) ?? null;
    let photoId: string;
    try {
      photoId = await uploadPhoto(file, prepare);
    } catch (cause) {
      const notice = cause instanceof Error && cause.message ? cause.message : UPLOAD_FAILED;
      // The photo it had, and what was read from it, are still here.
      change(key, (shot) => ({ ...shot, step: before === null ? "failed" : shot.values.producer || shot.values.name ? "read" : "unread", notice }));
      return;
    }
    // Removed while the photo was on its way: nobody wants it now.
    if (!current.current.has(key)) {
      void discardPhoto(photoId);
      return;
    }
    current.current.set(key, photoId);
    // The new photo is safe, so the one it replaces can go.
    if (before) void discardPhoto(before);
    change(key, (shot) => ({ ...shot, photoId, step: "reading", notice: null, failure: null }));
    queueRead(key, photoId);
  }

  function take(file: File) {
    const key = `shot-${nextKey.current++}`;
    current.current.set(key, null);
    setNotice(null);
    setShots((all) => [
      ...all,
      { key, photoId: null, step: "saving", values: EMPTY_FORM, edited: false, errors: {}, notice: null, failure: null, showMore: false, count: "1", choice: "existing" },
    ]);
    void store(key, file);
  }

  /** Takes a bottle's photo again. It keeps its place in the list, and the new label fills its details in. */
  function retake(key: string, file: File) {
    change(key, (shot) => ({ ...shot, step: "saving", edited: false, notice: null }));
    void store(key, file);
  }

  function readAgain(key: string, photoId: string) {
    change(key, (shot) => ({ ...shot, step: "reading", edited: false, notice: null, failure: null }));
    queueRead(key, photoId);
  }

  function remove(key: string) {
    const photoId = current.current.get(key);
    current.current.delete(key);
    if (photoId) void discardPhoto(photoId);
    setShots((all) => all.filter((shot) => shot.key !== key));
  }

  /** Why this photo is not a read label, in words, or null when nothing is wrong. */
  const problem = (shot: Shot) => shot.notice ?? (shot.failure ? readFailedWords(shot.failure) : null);

  const actions = (shot: Shot, index: number) => (
    <PhotoActions
      of={`bottle ${index + 1}`}
      saving={shot.step === "saving"}
      cannotRead={!shot.photoId || shot.step === "reading"}
      onRetake={(file) => retake(shot.key, file)}
      onReadAgain={() => shot.photoId && readAgain(shot.key, shot.photoId)}
      onRemove={() => remove(shot.key)}
    />
  );

  // Only photos that reached the server can become bottles.
  const kept = shots.filter((shot) => shot.photoId);
  const uploading = shots.some((shot) => shot.step === "saving");
  const stillReading = kept.filter((shot) => shot.step === "reading").length;
  const full = shots.length >= MAX_RAPID_ADD;
  // Bottles, not photos: one photo can stand for several of the same wine.
  const countOfShot = (shot: Shot) => {
    const count = parseQuantity(shot.count, ADD_RANGE);
    return count.ok ? count.quantity : 1;
  };
  const bottleTotal = kept.reduce((sum, shot) => sum + countOfShot(shot), 0);
  // Which of them are bottles already here: in order, so two photos never claim the same one.
  const shares = (wines = unplaced.wines) =>
    allotUnplaced(wines, kept.map((shot) => ({ wine: identityOf(shot.values), count: countOfShot(shot), choice: shot.choice })));
  const allotted = phase === "checking" || phase === "saving" ? shares() : [];
  const usedTotal = allotted.reduce((sum, one) => sum + one.use, 0);

  async function save(event: FormEvent) {
    event.preventDefault();
    const wines: WineDetails[] = [];
    const quantities: number[] = [];
    const problems = new Map<string, WineFieldErrors>();
    const countProblems = new Map<string, string>();
    for (const shot of kept) {
      const parsed = parseWineDetails(toPayload(shot.values));
      if (parsed.ok) wines.push(parsed.wine);
      else problems.set(shot.key, parsed.errors);
      const count = parseQuantity(shot.count, ADD_RANGE);
      if (count.ok) quantities.push(count.quantity);
      else countProblems.set(shot.key, count.error);
    }
    setShots((all) =>
      all.map((shot) => ({ ...shot, errors: problems.get(shot.key) ?? {}, countError: countProblems.get(shot.key) })),
    );
    const needLook = new Set([...problems.keys(), ...countProblems.keys()]);
    if (needLook.size > 0) {
      setNotice(`${bottles(needLook.size)} ${needLook.size === 1 ? "needs" : "need"} another look.`);
      return;
    }

    setNotice(null);
    setPhase("saving");
    if (!unplaced.known) {
      // The list had not arrived, so the choices were never on the screen. Show them before saving, not after.
      const late = await unplaced.load();
      if (late && shares(late).some((one) => one.offer > 0)) {
        setNotice(LOOK_FIRST);
        setPhase("checking");
        return;
      }
    }
    try {
      const response = await fetch("/api/bottles/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bottles: kept.map((shot, index) => ({
            photoId: shot.photoId,
            wine: wines[index],
            quantity: quantities[index],
            ...(allotted[index]?.use ? { existing: true } : {}),
          })),
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        wines?: AddedWine[];
        bottles?: { bottleId?: number; bottleIds?: number[]; wineId?: number; photoId?: string }[];
        error?: string;
        fields?: Record<string, WineFieldErrors>;
        quantities?: Record<string, string>;
      } | null;
      if (!response.ok || !Array.isArray(result?.wines)) {
        const fields = result?.fields;
        const counts = result?.quantities;
        if (fields || counts) {
          const keys = kept.map((shot) => shot.key);
          setShots((all) =>
            all.map((shot) => ({
              ...shot,
              errors: fields?.[String(keys.indexOf(shot.key))] ?? {},
              countError: counts?.[String(keys.indexOf(shot.key))],
            })),
          );
        }
        throw new Error(result?.error ?? SAVE_FAILED);
      }
      setAdded(result.wines);
      const names = new Map(result.wines.map((wine) => [wine.wineId, describeAdded(wine)]));
      setNewBottles(
        (result.bottles ?? []).flatMap((one, at) => {
          if (typeof one.wineId !== "number") return [];
          const wineId = one.wineId;
          const ids = Array.isArray(one.bottleIds) ? one.bottleIds : typeof one.bottleId === "number" ? [one.bottleId] : [];
          // The bottles of one photo go together into consecutive places.
          const group = one.photoId ?? `photo-${at}`;
          return ids.map((bottleId) => ({ bottleId, wineId, label: names.get(wineId) ?? "", group }));
        }),
      );
      setPhase("done");
      void unplaced.load();
      // These photos belong to bottles now.
      current.current.clear();
      setShots([]);
      remember([]);
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
      setPhase("checking");
    }
  }

  const thumbnail = (shot: Shot, className: string) => (
    <div className={`overflow-hidden rounded-card border border-mist bg-white ${className}`}>
      {shot.photoId && (
        // Served by our own signed-in-only route, so next/image is not used.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/photos/${shot.photoId}`} alt="" className="h-full w-full object-cover" />
      )}
    </div>
  );

  if (phase === "done") {
    const total = added.reduce((sum, wine) => sum + wine.added, 0);
    return (
      <section className="flex flex-col gap-5 pb-10" aria-live="polite">
        <PageHeading>
          {total > 0 ? `${bottles(total)} added to the cellar` : "Already in the cellar"}
        </PageHeading>
        <ul className="flex flex-col gap-2 text-left">
          {added.map((wine) => (
            <li key={wine.wineId}>
              {/* Each wine opens its page, where its research shows up as it lands. */}
              <Link
                href={`/wines/${wine.wineId}`}
                className="block rounded-card border border-mist bg-white px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/30"
              >
                <span className="block text-base font-medium text-ink">{describeAdded(wine)}</span>
                <span className="block text-sm text-ink/80">
                  {[wine.found ? `${bottles(wine.found)} already here` : null, wine.added > 0 ? `${bottles(wine.added)} added` : null].filter(Boolean).join(", ") ||
                    "Added earlier"}
                  {" · "}
                  {wine.bottlesInCellar} in the cellar
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <PlaceStep bottles={newBottles} />
        <button type="button" className={PRIMARY} onClick={() => setPhase("shooting")}>
          Add more bottles
        </button>
        <Link href="/" className={`${QUIET} mx-auto`}>
          Back to the start
        </Link>
      </section>
    );
  }

  if (phase === "shooting") {
    return (
      <section className="flex flex-col gap-5 pb-48">
        <PageHeading>Add several bottles</PageHeading>
        <p className="text-base text-ink/80">
          Take one photo per bottle. Labels are read while you keep going, and you check them all at the end.
        </p>

        {shots.length > 0 && (
          <ul className="flex flex-col" aria-label="Bottles photographed">
            {shots.map((shot, index) => (
              <li key={shot.key} className="flex items-start gap-3 border-b border-mist py-2 first:border-t">
                {thumbnail(shot, "mt-1 h-20 w-15 shrink-0")}
                <div className="flex min-w-0 flex-1 flex-col">
                  <p className="flex items-baseline justify-between gap-2 text-sm text-ink/80">
                    <span>Bottle {index + 1}</span>
                    <span data-step={shot.step}>{STEP_WORDS[shot.step]}</span>
                  </p>
                  <p className={problem(shot) ? "text-sm text-ink" : "truncate text-base text-ink"}>
                    {problem(shot) ?? wineWords(shot.values)}
                  </p>
                  {actions(shot, index)}
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Both buttons stay within reach of a thumb however many photos there are. */}
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-md flex-col items-center gap-2">
            <p role="status" className="text-sm text-ink/80 empty:hidden">
              {full ? `That is ${MAX_RAPID_ADD} bottles. Check these, then start another round.` : notice}
            </p>
            <input
              id={inputId}
              type="file"
              accept="image/*"
              capture="environment"
              className="peer sr-only"
              disabled={full}
              onChange={(event) => {
                const file = event.target.files?.[0];
                // Clear the field so taking the same shot twice still fires a change.
                event.target.value = "";
                if (file) take(file);
              }}
            />
            <label
              htmlFor={inputId}
              className={`${PRIMARY} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky ${
                full ? "opacity-60" : "cursor-pointer"
              }`}
            >
              {shots.length === 0 ? "Take the first photo" : "Take the next photo"}
            </label>
            {kept.length > 0 && (
              <button type="button" className={SECONDARY} disabled={uploading} onClick={() => setPhase("checking")}>
                Check {bottles(kept.length)}
              </button>
            )}
            <Link href="/" className={QUIET}>
              {shots.length === 0 ? "Back to the start" : "Not now"}
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const saving = phase === "saving";

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <PageHeading>Check the labels</PageHeading>
      <p className="text-sm text-ink/80">
        {kept.length === 0
          ? "No bottles left to check."
          : "Change anything that does not match the bottle, then add them all."}
      </p>

      {kept.map((shot, index) => {
        const set = <K extends keyof FormValues>(field: K, value: FormValues[K]) =>
          change(shot.key, (one) => ({ ...one, edited: true, values: { ...one.values, [field]: value } }));
        const heading = `Bottle ${index + 1} of ${kept.length}`;
        const moreId = `${inputId}-more-${shot.key}`;
        // A problem in a field that is folded away would be invisible.
        const moreProblem = (["vineyard", "appellation", "subRegion", "region", "country", "grapes", "colour", "style"] as const).some(
          (field) => shot.errors[field],
        );
        const showMore = shot.showMore || moreProblem;
        return (
          <fieldset
            key={shot.key}
            aria-label={heading}
            disabled={saving}
            className="flex min-w-0 flex-col gap-3 rounded-card border border-mist bg-white p-3"
          >
            <div className="flex items-center gap-3">
              {thumbnail(shot, "h-24 w-18 shrink-0")}
              <div className="flex min-w-0 flex-col items-start text-left">
                <p className="text-base font-semibold text-ink">{heading}</p>
                <p role={shot.step === "reading" ? "status" : undefined} className="text-sm text-ink/80">
                  {shot.step === "reading"
                    ? "Reading the label…"
                    : shot.step === "saving"
                      ? "Saving the photo…"
                      : problem(shot)}
                  {shot.failure && shot.step === "unread" ? ` ${TYPE_IT_IN}` : null}
                </p>
                {actions(shot, index)}
              </div>
            </div>

            {shot.step !== "reading" && shot.step !== "saving" && (
              <AlreadyInCellar
                offer={allotted[index]?.offer ?? 0}
                count={countOfShot(shot)}
                choice={shot.choice}
                onChange={(choice) => change(shot.key, (one) => ({ ...one, choice }))}
              />
            )}
            <WineMainFields values={shot.values} errors={shot.errors} set={set} />
            <QuantityField
              inline
              label="How many bottles?"
              value={shot.count}
              onChange={(count) => change(shot.key, (one) => ({ ...one, count }))}
              range={ADD_RANGE}
              error={shot.countError}
              disabled={saving}
            />

            <button
              type="button"
              aria-expanded={showMore}
              aria-controls={moreId}
              className={`${QUIET} -ml-3 self-start`}
              onClick={() => change(shot.key, (one) => ({ ...one, showMore: !showMore }))}
            >
              {showMore ? "Fewer details" : "More details"}
            </button>
            <div id={moreId} hidden={!showMore} className="flex flex-col gap-3">
              <WineMoreFields values={shot.values} errors={shot.errors} set={set} />
            </div>
          </fieldset>
        );
      })}

      <button
        type="button"
        className={`${QUIET} mx-auto`}
        onClick={() => {
          setNotice(null);
          setPhase("shooting");
        }}
      >
        Take more photos
      </button>

      {/* Stays within reach of a thumb however long the list is. */}
      <div className="sticky bottom-0 -mx-6 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
          {saving
            ? "Adding the bottles…"
            : notice ?? (stillReading > 0 ? `Still reading ${stillReading === 1 ? "1 label" : `${stillReading} labels`}…` : null)}
        </p>
        <button type="submit" disabled={saving || uploading || kept.length === 0} className={PRIMARY}>
          {kept.length === 0 ? "Add to the cellar" : saveWords(bottleTotal, usedTotal)}
        </button>
      </div>
    </form>
  );
}
