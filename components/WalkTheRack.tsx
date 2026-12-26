"use client";

import Link from "next/link";
import { type FormEvent, Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { AlreadyInCellar, identityOf, useUnplaced } from "@/components/AlreadyInCellar";
import { PhotoActions } from "@/components/PhotoActions";
import { RowColumn, RowPicture } from "@/components/RackPicture";
import { EMPTY_FORM, type FormValues, WineMainFields, WineMoreFields, toForm, toPayload } from "@/components/WineFields";
import { PageHeading } from "@/components/PageHeading";
import { QuantityField } from "@/components/QuantityField";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";
import {
  type CabinetPicture,
  type LayoutRow,
  type LayoutSection,
  type Occupant,
  type Position,
  placeIsFree,
  rowCapacity,
  sectionPlaces,
} from "@/lib/cabinet/layout";
import {
  MAX_WALK_SAVE,
  type Walk,
  type WalkEntry,
  type WalkKind,
  canGoBack,
  finishedRow,
  freePlaceIn,
  heldIn,
  lastWine,
  markSaved,
  movedWords,
  newWalk,
  nextRow,
  otherSide,
  parseWalk,
  placeLook,
  rowOf,
  stopLines,
  stopWords,
  unsavedBottles,
  walkBack,
  walkEnd,
  walkMove,
  walkProgress,
  walkRecord,
  walkRecordCount,
  walkRemove,
  walkStop,
} from "@/lib/cabinet/walk";
import { type ExistingChoice, allotUnplaced } from "@/lib/cabinet/unplaced";
import { readLabel } from "@/lib/labels/read";
import { type ReadFailure, TYPE_IT_IN, readFailedWords } from "@/lib/labels/reasons";
import { downscalePhoto } from "@/lib/photos/downscale";
import { discardPhoto, uploadPhoto } from "@/lib/photos/upload";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";

type WalkTheRackProps = {
  picture: CabinetPicture;
  /** Replaced in tests. Shrinks the photo in the browser before upload. */
  prepare?: (file: Blob) => Promise<Blob>;
  /** The wait before the one automatic retry of a failed read. For tests. */
  retryMs?: number;
};

/** Where one photographed bottle has got to. */
type Step = "saving" | "reading" | "read" | "unread" | "failed";

type Shot = {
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
  /** Whether this bottle, and the ones marked as the same wine, are ones already in the cellar with no place. */
  choice: ExistingChoice;
};

type Phase = "choose" | "resume" | "walking" | "checking" | "saving";

/** What is kept on this phone so a walk can be paused and picked up later at the same place. */
type Kept = { walk: Walk; shots: Record<string, Pick<Shot, "photoId" | "step" | "values" | "edited" | "failure"> & { choice?: ExistingChoice }>; atEnd: boolean };

export const WALK_STORAGE_KEY = "cloud-wine:walk";
const UPLOAD_FAILED = "That photo did not save. Take it again.";
const SAVE_FAILED = "That did not save. Try again.";
const LOOK_FIRST = "Some of these may already be in the cellar. Check which bottles they are, then save.";

const PRIMARY =
  "flex min-h-14 w-full items-center justify-center gap-2 rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60";
const SECONDARY =
  "flex min-h-14 w-full items-center justify-center rounded-card border border-mist bg-white px-3 text-base font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60";
const SKIP =
  "flex min-h-12 w-full items-center justify-center rounded-card border border-mist bg-white px-2 text-sm font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90";
const QUIET =
  "flex min-h-11 items-center px-3 text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky disabled:opacity-60";

const bottles = (count: number) => (count === 1 ? "1 bottle" : `${count} bottles`);

const shotName = (shot: Shot | undefined): string => {
  if (!shot) return "A bottle";
  const { producer, name, vintage, nonVintage } = shot.values;
  const words = [producer.trim(), name.trim() === producer.trim() ? "" : name.trim(), nonVintage ? "NV" : vintage.trim()]
    .filter(Boolean)
    .join(" ");
  if (words) return words;
  if (shot.step === "failed") return "Photo not saved";
  return shot.step === "saving" || shot.step === "reading" ? "Reading the label…" : "Label not read";
};

function keep(kept: Kept | null) {
  try {
    if (!kept) window.localStorage.removeItem(WALK_STORAGE_KEY);
    else window.localStorage.setItem(WALK_STORAGE_KEY, JSON.stringify(kept));
  } catch {
    // Private browsing or a full store: the walk simply is not kept for later.
  }
}

function recall(): Kept | null {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(WALK_STORAGE_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return null;
    const walk = parseWalk((raw as { walk?: unknown }).walk);
    const shots = (raw as { shots?: unknown }).shots;
    if (!walk || !shots || typeof shots !== "object") return null;
    return { walk, shots: shots as Kept["shots"], atEnd: (raw as { atEnd?: unknown }).atEnd === true };
  } catch {
    return null;
  }
}

const allSections = (picture: CabinetPicture): LayoutSection[] => picture.cabinets.flatMap((cabinet) => cabinet.sections);

/** The first row from the top with a free place, which is where a new walk starts by default. */
function firstOpenRow(section: LayoutSection, occupants: readonly Occupant[]): number {
  const rows = new Map(section.rows.map((row) => [row.id, row]));
  const place = sectionPlaces(section).find((one) => placeIsFree(rows.get(one.rowId)!, one, occupants));
  return place ? rows.get(place.rowId)!.number : 1;
}

/**
 * Walk the rack: guided loading. Pick a rack and a starting row; the screen
 * names each place in turn in large type, the person photographs the bottle
 * there (or says it is the same wine as the last one) and the walk moves on by
 * itself. Empty places are passed by one at a time, a side or a row at a time,
 * or by tapping a place in the picture of the row or a row of the rack; a
 * place nobody recorded is empty, and skipping saves nothing. Labels are read in the background,
 * and the bottles are checked once at the end of each row, or of the rack.
 * The walk is kept on this phone, so it can be paused and picked up later.
 */
export function WalkTheRack({ picture, prepare = downscalePhoto, retryMs }: WalkTheRackProps) {
  const inputId = useId();
  const sections = allSections(picture);
  const [occupants, setOccupants] = useState<Occupant[]>(picture.placed);
  const [phase, setPhase] = useState<Phase>("choose");
  const [walk, setWalk] = useState<Walk | null>(null);
  const [shots, setShots] = useState<Record<string, Shot>>({});
  const [atEnd, setAtEnd] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // The last move, said in one line, with the words of the heading that changed.
  const [moved, setMoved] = useState<{ words: string; row: boolean; place: boolean[] } | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  // How many bottles of the wine sit from this place on: a count moves the walk on that many places.
  const [here, setHere] = useState("1");
  const [chosenSection, setChosenSection] = useState<number>(sections[0]?.id ?? 0);
  const [chosenRow, setChosenRow] = useState<number>(() => (sections[0] ? firstOpenRow(sections[0], picture.placed) : 1));
  // The place picked to start at; null for the first free one of the row.
  const [chosenPlace, setChosenPlace] = useState<Position | null>(null);
  // Bottles already in the cellar with no place: the ones in the rack may be them.
  const unplaced = useUnplaced();
  const nextKey = useRef(0);
  const restored = useRef(false);
  // Labels are read one at a time, in the order photographed, so a real provider is not flooded.
  const reads = useRef<Promise<void>>(Promise.resolve());

  // The photo each place has now (null while its first is saving), to tell a late answer about a
  // photo that was dropped or replaced from one that is still wanted.
  const current = useRef(new Map<string, string | null>());

  const section = walk ? sections.find((one) => one.id === walk.sectionId) : undefined;
  const stop = section && walk ? walkStop(section, walk, occupants) : null;

  const change = useCallback((key: string, update: (shot: Shot) => Shot) => {
    setShots((all) => (all[key] ? { ...all, [key]: update(all[key]) } : all));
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

  // Offer to pick a paused walk back up, when its rack is still there.
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const kept = recall();
    if (!kept || !allSections(picture).some((one) => one.id === kept.walk.sectionId)) {
      if (kept) keep(null);
      return;
    }
    const back: Record<string, Shot> = {};
    for (const [key, one] of Object.entries(kept.shots)) {
      if (!one || typeof one !== "object") continue;
      back[key] = {
        photoId: typeof one.photoId === "string" ? one.photoId : null,
        // A label that did not read, kept with no reason, is simply read again.
        step: !one.photoId ? "failed" : one.step === "read" || (one.step === "unread" && one.failure) ? one.step : "reading",
        failure: one.photoId && one.step === "unread" && one.failure ? one.failure : null,
        values: { ...EMPTY_FORM, ...one.values },
        edited: Boolean(one.edited),
        errors: {},
        notice: one.photoId ? null : UPLOAD_FAILED,
        showMore: false,
        choice: one.choice === "new" ? "new" : "existing",
      };
    }
    // New places get keys after every key the kept walk used.
    nextKey.current =
      1 + Math.max(-1, ...[...kept.walk.entries.map((entry) => entry.key), ...Object.keys(back)].map((key) => Number(key.split("-")[1]) || 0));
    for (const [key, shot] of Object.entries(back)) current.current.set(key, shot.photoId);
    // Storage is only readable in the browser, so the kept walk comes in just after the first render.
    queueMicrotask(() => {
      setWalk(kept.walk);
      setShots(back);
      setAtEnd(kept.atEnd);
      setPhase("resume");
      for (const [key, shot] of Object.entries(back)) {
        if (shot.step === "reading" && shot.photoId) queueRead(key, shot.photoId);
      }
    });
  }, [picture, queueRead]);

  // Keep the walk on this phone after every change.
  useEffect(() => {
    if (!restored.current || phase === "choose" || !walk) return;
    const walked = allSections(picture).find((one) => one.id === walk.sectionId);
    // A walk that reached the end of its rack with everything saved has nothing left to pick up.
    if (walked && unsavedBottles(walk).length === 0 && walkStop(walked, walk, occupants) === null) {
      keep(null);
      return;
    }
    // Only the photos the walk still needs: unsaved ones, and the one "Same wine" would repeat.
    const wanted = new Set(walk.entries.filter((entry) => !entry.saved).flatMap((entry) => [entry.key, entry.source ?? ""]));
    const source = lastWine(walk);
    if (source) wanted.add(source);
    const keptShots: Kept["shots"] = {};
    for (const [key, shot] of Object.entries(shots)) {
      if (wanted.has(key)) keptShots[key] = { photoId: shot.photoId, step: shot.step, values: shot.values, edited: shot.edited, failure: shot.failure, choice: shot.choice };
    }
    keep({ walk, shots: keptShots, atEnd });
  }, [walk, shots, atEnd, phase, picture, occupants]);

  if (sections.length === 0) {
    return (
      <section className="flex flex-col gap-4">
        <PageHeading>Walk the rack</PageHeading>
        <p className="text-base text-ink/80">Set up the cabinet first, so the walk knows its racks and rows.</p>
        <Link href="/cabinet/setup" className={PRIMARY}>
          Set up the cabinet
        </Link>
      </section>
    );
  }

  /** Takes the walk on to its next state, and makes the move plain. */
  function go(next: Walk) {
    if (!section || !walk) return;
    const to = walkStop(section, next, occupants);
    const words = movedWords(section, stop, to);
    if (words && to) {
      const before = stop ? stopLines(section, stop) : { row: "", place: [] };
      const after = stopLines(section, to);
      setMoved({ words, row: before.row !== after.row, place: after.place.map((word, index) => word !== before.place[index]) });
    } else setMoved(null);
    setWalk(next);
  }

  /** Goes somewhere without recording anything. */
  function skipTo(to: Position | "end") {
    if (!walk || !section) return;
    const key = `place-${nextKey.current++}`;
    const next = to === "end" ? walkEnd(section, walk, occupants, key) : walkMove(section, walk, occupants, to, key);
    if (next === walk) return;
    setHere("1");
    setNotice(null);
    go(next);
  }

  function skipToRow(row: LayoutRow) {
    if (!walk || (stop && stop.rowId === row.id)) return;
    const free = freePlaceIn(row, walk, occupants);
    if (free) skipTo(free);
  }

  function record(kind: WalkKind, file?: File) {
    if (!walk || !section) return;
    const key = `place-${nextKey.current}`;
    const count = parseQuantity(here, ADD_RANGE);
    let next: Walk;
    let shortBy: string | null = null;
    if (kind !== "skip" && count.ok && count.quantity > 1) {
      const rowNumber = rowOf(section, walkStop(section, walk, occupants) ?? { rowId: -1, across: null, depth: null })?.number;
      const many = walkRecordCount(section, walk, occupants, kind, count.quantity, () => `place-${nextKey.current++}`);
      next = many.walk;
      if (many.rowEnded && rowNumber !== undefined) {
        const left = count.quantity - many.recorded;
        shortBy = `${many.recorded} in row ${rowNumber}, which is full from there. Walk on for the other ${left === 1 ? "one" : left}.`;
      }
    } else {
      nextKey.current += 1;
      next = walkRecord(section, walk, occupants, kind, key);
    }
    setHere("1");
    if (next === walk) return;
    setNotice(shortBy);
    go(next);
    if (kind !== "photo" || !file) return;
    current.current.set(key, null);
    setShots((all) => ({
      ...all,
      [key]: { photoId: null, step: "saving", values: EMPTY_FORM, edited: false, errors: {}, notice: null, failure: null, showMore: false, choice: "existing" },
    }));
    void store(key, file);
  }

  /** Saves the photo of one place, instead of the one it had if there was one, then reads its label. */
  async function store(key: string, file: File) {
    const before = current.current.get(key) ?? null;
    let photoId: string;
    try {
      photoId = await uploadPhoto(file, prepare);
    } catch (cause) {
      const words = cause instanceof Error && cause.message ? cause.message : UPLOAD_FAILED;
      // The photo it had, and what was read from it, are still here.
      change(key, (shot) => ({
        ...shot,
        step: before === null ? "failed" : shot.values.producer || shot.values.name ? "read" : "unread",
        notice: words,
      }));
      return;
    }
    // Dropped while the photo was on its way: nobody wants it now.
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

  /** Forgets one place's photo, and deletes it. */
  function dropShot(key: string) {
    const photoId = current.current.get(key);
    current.current.delete(key);
    if (photoId) void discardPhoto(photoId);
    setShots((all) => {
      const rest = { ...all };
      delete rest[key];
      return rest;
    });
  }

  function retake(key: string, file: File) {
    change(key, (shot) => ({ ...shot, step: "saving", edited: false, notice: null }));
    void store(key, file);
  }

  function readAgain(key: string) {
    const photoId = current.current.get(key);
    if (!photoId) return;
    change(key, (shot) => ({ ...shot, step: "reading", edited: false, notice: null, failure: null }));
    queueRead(key, photoId);
  }

  function removePhoto(key: string) {
    if (!walk) return;
    const next = walkRemove(walk, key);
    if (next === walk) return;
    const repeats = walk.entries.length - next.entries.length - 1;
    dropShot(key);
    setWalk(next);
    setMoved(null);
    setNotice(
      repeats > 0 ? `Removed, with the ${repeats === 1 ? "bottle" : `${repeats} bottles`} marked as the same wine.` : "Removed.",
    );
    // Nothing left to check: back to the walk.
    if (phase === "checking" && unsavedBottles(next).length === 0) setPhase("walking");
  }

  /** Why this photo is not a read label, in words, or null when nothing is wrong. */
  const problem = (shot: Shot | undefined) =>
    shot ? (shot.notice ?? (shot.failure ? readFailedWords(shot.failure) : null)) : null;

  const actions = (key: string, shot: Shot, where: string) => (
    <PhotoActions
      of={where}
      saving={shot.step === "saving"}
      cannotRead={!shot.photoId || shot.step === "reading"}
      onRetake={(file) => retake(key, file)}
      onReadAgain={() => readAgain(key)}
      onRemove={() => removePhoto(key)}
    />
  );

  function backOne() {
    if (!walk || !canGoBack(walk)) return;
    const last = walk.entries.at(-1)!;
    go(walkBack(walk));
    setNotice(null);
    if (last.kind === "photo") dropShot(last.key);
  }

  function start() {
    keep(null);
    current.current.clear();
    setShots({});
    setAtEnd(false);
    setSavedCount(0);
    setNotice(null);
    setMoved(null);
    const from = sections.find((one) => one.id === chosenSection)?.rows.find((row) => row.number === chosenRow);
    setWalk(newWalk(chosenSection, chosenRow, chosenPlace ?? (from ? freePlaceIn(from, null, occupants) : null)));
    setPhase("walking");
  }

  function startAgain() {
    // The photos of the walk being dropped are not wanted any more.
    if (walk) {
      for (const entry of walk.entries) {
        if (!entry.saved && entry.kind === "photo") dropShot(entry.key);
      }
    }
    current.current.clear();
    keep(null);
    setWalk(null);
    setShots({});
    setPhase("choose");
  }

  const pending: WalkEntry[] = walk ? unsavedBottles(walk) : [];
  /** The wine a bottle stands for: its own photo, or for "Same wine", the photo it repeats. */
  const shotFor = (entry: WalkEntry) => shots[entry.kind === "same" ? (entry.source ?? "") : entry.key];

  /** The photo a bottle's wine comes from. The bottles of one photo are one group, and share one choice. */
  const groupOf = (entry: WalkEntry) => (entry.kind === "same" ? (entry.source ?? entry.key) : entry.key);
  const groups = [...new Set(pending.map(groupOf))];
  const countIn = (group: string) => pending.filter((entry) => groupOf(entry) === group).length;
  // Which of them are bottles already here: in order, so two photos never claim the same one.
  const shares = (wines = unplaced.wines) =>
    new Map(
      allotUnplaced(
        wines,
        groups.map((group) => ({
          wine: shots[group] ? identityOf(shots[group].values) : null,
          count: countIn(group),
          choice: shots[group]?.choice ?? "existing",
        })),
      ).map((one, index) => [groups[index], one]),
    );
  const allotted = phase === "checking" || phase === "saving" ? shares() : new Map<string, never>();
  /** The question for a group, on the first bottle of it. */
  const whichBottle = (entry: WalkEntry) => {
    const group = groupOf(entry);
    const shot = shots[group];
    if (!shot || shot.step === "reading" || shot.step === "saving") return null;
    if (pending.find((one) => groupOf(one) === group) !== entry) return null;
    return (
      <AlreadyInCellar
        offer={allotted.get(group)?.offer ?? 0}
        count={countIn(group)}
        choice={shot.choice}
        onChange={(choice) => change(group, (one) => ({ ...one, choice }))}
      />
    );
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!walk || !section) return;
    const problems = new Map<string, WineFieldErrors>();
    const using = new Map([...allotted].map(([group, one]) => [group, one.use]));
    const payload = pending.map((entry) => {
      const shot = shotFor(entry);
      const parsed = parseWineDetails(toPayload(shot?.values ?? EMPTY_FORM));
      const ownKey = entry.kind === "same" ? (entry.source ?? entry.key) : entry.key;
      if (!parsed.ok) problems.set(ownKey, parsed.errors);
      // The first bottles of a group are the ones already here; the rest are new.
      const left = using.get(groupOf(entry)) ?? 0;
      if (left > 0) using.set(groupOf(entry), left - 1);
      return {
        ...(left > 0 ? { existing: true } : {}),
        photoId: entry.kind === "photo" ? (shot?.photoId ?? null) : null,
        wine: parsed.ok ? parsed.wine : null,
        rowId: entry.position.rowId,
        across: entry.position.across,
        depth: entry.position.depth,
      };
    });
    setShots((all) => Object.fromEntries(Object.entries(all).map(([key, shot]) => [key, { ...shot, errors: problems.get(key) ?? {} }])));
    if (problems.size > 0) {
      setNotice(`${bottles(problems.size)} ${problems.size === 1 ? "needs" : "need"} another look.`);
      return;
    }
    if (pending.some((entry) => entry.kind === "photo" && !shots[entry.key]?.photoId)) {
      setNotice("A photo did not save. Retake it, or remove it.");
      return;
    }
    setNotice(null);
    setPhase("saving");
    if (!unplaced.known) {
      // The list had not arrived, so the choices were never on the screen. Show them before saving, not after.
      const late = await unplaced.load();
      if (late && [...shares(late).values()].some((one) => one.offer > 0)) {
        setNotice(LOOK_FIRST);
        setPhase("checking");
        return;
      }
    }
    try {
      const response = await fetch("/api/cabinet/walk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bottles: payload }),
      });
      const result = (await response.json().catch(() => null)) as {
        bottles?: { bottleId?: number; wineId?: number }[];
        error?: string;
        index?: number;
      } | null;
      if (!response.ok || !Array.isArray(result?.bottles)) {
        const where = typeof result?.index === "number" ? pending[result.index] : undefined;
        const message = result?.error ?? SAVE_FAILED;
        throw new Error(where ? `${stopWords(section, where.position)}: ${message}` : message);
      }
      const placed = result.bottles.flatMap((one, index): Occupant[] =>
        typeof one.bottleId === "number" && typeof one.wineId === "number"
          ? [{ ...pending[index].position, bottleId: one.bottleId, wineId: one.wineId }]
          : [],
      );
      setOccupants((all) => [...all.filter((one) => !placed.some((p) => p.bottleId === one.bottleId)), ...placed]);
      setSavedCount((count) => count + placed.length);
      setWalk(markSaved(walk));
      setMoved(null);
      setPhase("walking");
      void unplaced.load();
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
      setPhase("checking");
    }
  }

  if (phase === "choose" || !walk || !section) {
    const picked = sections.find((one) => one.id === chosenSection) ?? sections[0];
    const pickedRow = picked.rows.find((row) => row.number === chosenRow);
    const from = chosenPlace ?? (pickedRow ? freePlaceIn(pickedRow, null, occupants) : null);
    return (
      <section className="flex flex-col gap-5 pb-10">
        <PageHeading>Walk the rack</PageHeading>
        <p className="text-base text-ink/80">
          Go along a rack place by place. The app names each place; photograph the bottle there and it moves on by
          itself. Skip what is empty.
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-ink">Which rack</legend>
          {sections.map((one) => (
            <label
              key={one.id}
              className="flex min-h-12 items-center gap-3 rounded-card border border-mist bg-white px-4 has-[:checked]:border-burgundy"
            >
              <input
                type="radio"
                name="walk-rack"
                value={one.id}
                checked={picked.id === one.id}
                className="h-5 w-5 accent-burgundy"
                onChange={() => {
                  setChosenSection(one.id);
                  setChosenRow(firstOpenRow(one, occupants));
                  setChosenPlace(null);
                }}
              />
              <span className="text-base text-ink">{one.name}</span>
              <span className="ml-auto text-sm text-ink/80 tabular-nums">{one.rows.length} rows</span>
            </label>
          ))}
        </fieldset>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold text-ink">Start at row</span>
          <select
            value={chosenRow}
            onChange={(event) => {
              setChosenRow(Number(event.target.value));
              setChosenPlace(null);
            }}
            className="min-h-12 rounded-card border border-mist bg-white px-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            {picked.rows.map((row) => (
              <option key={row.id} value={row.number}>
                Row {row.number}
              </option>
            ))}
          </select>
        </label>
        {pickedRow && pickedRow.bin === null && rowCapacity(pickedRow) > 1 && (
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold text-ink">
              Start at place
              <span className="font-normal text-ink/80">
                {from ? `: ${stopLines(picked, from).place.join(" · ")}` : ": this row is full, so the next one down"}
              </span>
            </p>
            <RowPicture
              row={pickedRow}
              held={heldIn(pickedRow, null, occupants)}
              look={(place) =>
                !placeIsFree(pickedRow, place, occupants)
                  ? "filled"
                  : from && from.across === place.across && from.depth === place.depth
                    ? "current"
                    : "open"
              }
              onPick={setChosenPlace}
            />
          </div>
        )}
        <button type="button" className={PRIMARY} onClick={start}>
          Start walking
        </button>
        <Link href="/cabinet" className={`${QUIET} mx-auto`}>
          Not now
        </Link>
      </section>
    );
  }

  if (phase === "resume") {
    return (
      <section className="flex flex-col gap-5 pb-10">
        <PageHeading>Walk the rack</PageHeading>
        <p className="text-base text-ink/80">
          {stop ? "A walk was paused here:" : `A walk of ${section.name} reached the end of the rack.`}
        </p>
        {stop && <p className="text-2xl font-semibold text-ink">{stopWords(section, stop)}</p>}
        {pending.length > 0 && <p className="text-sm text-ink/80">{bottles(pending.length)} still to check.</p>}
        <button type="button" className={PRIMARY} onClick={() => setPhase("walking")}>
          {stop ? "Pick up where you left off" : "Pick it up"}
        </button>
        <button type="button" className={SECONDARY} onClick={startAgain}>
          Start a new walk
        </button>
      </section>
    );
  }

  if (phase === "checking" || phase === "saving") {
    const saving = phase === "saving";
    const rowIds = new Set(pending.map((entry) => entry.position.rowId));
    const oneRow = rowIds.size === 1 ? section.rows.find((row) => rowIds.has(row.id)) : undefined;
    const uploading = pending.some((entry) => shots[entry.key]?.step === "saving");
    const stillReading = pending.filter((entry) => shotFor(entry)?.step === "reading" || shotFor(entry)?.step === "saving").length;
    return (
      <form onSubmit={save} noValidate className="flex flex-col gap-4">
        <PageHeading>{oneRow ? `Check row ${oneRow.number}` : "Check the bottles"}</PageHeading>
        <p className="text-sm text-ink/80">Change anything that does not match the bottle, then save them in their places.</p>
        {pending.map((entry, index) => {
          const where = stopWords(section, entry.position);
          if (entry.kind === "same") {
            return (
              <div key={entry.key} className="rounded-card border border-mist bg-white px-4 py-3">
                <p className="text-sm font-semibold text-ink">{where}</p>
                <p className="text-sm text-ink/80">Same wine as the last one: {shotName(shotFor(entry))}</p>
                {whichBottle(entry)}
              </div>
            );
          }
          const shot = shots[entry.key];
          if (!shot) return null;
          const set = <K extends keyof FormValues>(field: K, value: FormValues[K]) =>
            change(entry.key, (one) => ({ ...one, edited: true, values: { ...one.values, [field]: value } }));
          const moreId = `${inputId}-more-${entry.key}`;
          const moreProblem = (["vineyard", "appellation", "subRegion", "region", "country", "grapes", "colour", "style"] as const).some(
            (field) => shot.errors[field],
          );
          const showMore = shot.showMore || moreProblem;
          return (
            <fieldset
              key={entry.key}
              aria-label={`${where}, bottle ${index + 1} of ${pending.length}`}
              disabled={saving}
              className="flex min-w-0 flex-col gap-3 rounded-card border border-mist bg-white p-3"
            >
              <div className="flex items-center gap-3">
                <div className="h-24 w-18 shrink-0 overflow-hidden rounded-card border border-mist bg-white">
                  {shot.photoId && (
                    // Served by our own signed-in-only route, so next/image is not used.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/photos/${shot.photoId}`} alt="" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="flex min-w-0 flex-col items-start text-left">
                  <p className="text-base font-semibold text-ink">{where}</p>
                  <p role={shot.step === "reading" ? "status" : undefined} className="text-sm text-ink/80">
                    {shot.step === "reading" || shot.step === "saving" ? "Reading the label…" : problem(shot)}
                    {shot.failure && shot.step === "unread" ? ` ${TYPE_IT_IN}` : null}
                  </p>
                  {actions(entry.key, shot, where)}
                </div>
              </div>
              {whichBottle(entry)}
              <WineMainFields values={shot.values} errors={shot.errors} set={set} />
              <button
                type="button"
                aria-expanded={showMore}
                aria-controls={moreId}
                className={`${QUIET} -ml-3 self-start`}
                onClick={() => change(entry.key, (one) => ({ ...one, showMore: !showMore }))}
              >
                {showMore ? "Fewer details" : "More details"}
              </button>
              <div id={moreId} hidden={!showMore} className="flex flex-col gap-3">
                <WineMoreFields values={shot.values} errors={shot.errors} set={set} />
              </div>
            </fieldset>
          );
        })}
        <button type="button" className={`${QUIET} mx-auto`} disabled={saving} onClick={() => setPhase("walking")}>
          Back to the walk
        </button>
        <div className="sticky bottom-0 -mx-6 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
            {saving
              ? "Saving the bottles…"
              : notice ?? (stillReading > 0 ? `Still reading ${stillReading === 1 ? "1 label" : `${stillReading} labels`}…` : null)}
          </p>
          <button type="submit" disabled={saving || uploading || pending.length === 0 || pending.length > MAX_WALK_SAVE} className={PRIMARY}>
            Save {bottles(pending.length)} in place
          </button>
        </div>
      </form>
    );
  }

  // Walking.
  const progress = walkProgress(section, stop);
  const rowDone = finishedRow(section, walk, stop);
  const offerCheck = pending.length > 0 && (stop === null || (rowDone !== null && !atEnd));
  const latest = pending.slice(-3).reverse();
  // A photo that did not read stays in sight, however far the walk has gone on since.
  const recent = [...latest, ...pending.filter((entry) => !latest.includes(entry) && problem(shots[entry.key]) !== null)];
  const canRepeat = lastWine(walk) !== null;
  const troubled = pending.filter((entry) => problem(shots[entry.key]) !== null).length;
  const stopRow = stop ? rowOf(section, stop) : undefined;
  const lines = stop ? stopLines(section, stop) : null;
  const across = otherSide(section, walk, occupants);
  const below = nextRow(section, walk, occupants);
  const hasRoom = section.rows.some((row) => freePlaceIn(row, walk, occupants) !== null);
  // Words that just changed flash once. Keyed by the words, so only a change starts it.
  const changed = (yes: boolean | undefined) => (yes ? "rounded motion-safe:animate-changed" : "");

  return (
    <section className="-mt-2 flex flex-col gap-3 pb-[24rem]">
      <div className="flex flex-col gap-1">
        <PageHeading>Walk the rack</PageHeading>
        <div
          role="progressbar"
          aria-label="Where you are in the rack"
          aria-valuemin={1}
          aria-valuemax={progress.of}
          aria-valuenow={progress.row}
          aria-valuetext={progress.words}
          className="h-1.5 w-full overflow-hidden rounded-full bg-mist"
        >
          <div className="h-full bg-burgundy" style={{ width: `${Math.round((progress.row / progress.of) * 100)}%` }} />
        </div>
        <p className="text-sm text-ink/80 tabular-nums">
          {progress.words}
          {savedCount > 0 && ` · ${bottles(savedCount)} saved`}
        </p>
      </div>

      {offerCheck ? (
        <div className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4" aria-live="polite">
          <p className="text-xl font-semibold text-ink">
            {stop === null ? "That is the end of the rack." : `Row ${rowDone!.number} is done.`}
          </p>
          <p className="text-sm text-ink/80">{bottles(pending.length)} to check before they are saved in their places.</p>
        </div>
      ) : stop && stopRow && lines ? (
        <div className="flex flex-col gap-1">
          <h2 className="text-3xl leading-tight font-semibold break-words text-ink">
            <span className="block">
              <span key={lines.row} className={changed(moved?.row)}>
                {lines.row}
              </span>
            </span>{" "}
            <span className="block">
              {lines.place.map((word, index) => (
                <Fragment key={index}>
                  {index > 0 && " · "}
                  <span key={word} className={changed(moved?.place[index])}>
                    {word}
                  </span>
                </Fragment>
              ))}
            </span>
          </h2>
          <p role="status" className="min-h-5 text-sm text-ink/80">
            {moved?.words}
          </p>
          <div className="flex h-44 items-start gap-3">
            <RowPicture
              row={stopRow}
              held={heldIn(stopRow, walk, occupants)}
              look={(place) => placeLook(section, walk, occupants, place)}
              onPick={skipTo}
            />
            <RowColumn
              rows={section.rows}
              currentRowId={stopRow.id}
              heldIn={(row) => heldIn(row, walk, occupants)}
              onPick={skipToRow}
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3" aria-live="polite">
          <p className="text-xl font-semibold text-ink">That is the end of the rack.</p>
          <p className="text-base text-ink/80">
            {savedCount > 0 ? `${bottles(savedCount)} saved in ${section.name}.` : hasRoom ? "No bottles recorded." : `Every place in ${section.name} is filled.`}
          </p>
        </div>
      )}

      {recent.length > 0 && (
        <ul id="just-walked" className="flex flex-col gap-1 text-sm" aria-label="Just walked">
          {recent.map((entry) => (
            <li key={entry.key} className="flex flex-col border-b border-mist py-1">
              <span className="text-ink/80">{stopWords(section, entry.position)}</span>
              <span className="text-ink">
                {entry.kind === "same" ? `Same wine: ${shotName(shotFor(entry))}` : shotName(shots[entry.key])}
              </span>
              {problem(shots[entry.key]) !== null && (
                <>
                  <span className="text-ink">{problem(shots[entry.key])}</span>
                  {actions(entry.key, shots[entry.key], stopWords(section, entry.position))}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Everything is within reach of a thumb. */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-mist bg-canvas px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-md flex-col items-stretch gap-2">
          <p role="status" className="text-center text-sm text-ink/80 empty:hidden">
            {notice}
          </p>
          {troubled > 0 && (
            <a href="#just-walked" className={`${QUIET} justify-center`}>
              {troubled === 1 ? "1 photo needs a look" : `${troubled} photos need a look`}
            </a>
          )}
          {offerCheck ? (
            <>
              <button type="button" className={PRIMARY} onClick={() => setPhase("checking")}>
                {stop === null || rowDone === null ? `Check ${bottles(pending.length)}` : `Check row ${rowDone.number}`}
              </button>
              {stop !== null && (
                <button type="button" className={SECONDARY} onClick={() => setAtEnd(true)}>
                  Keep going, check at the end
                </button>
              )}
            </>
          ) : stop ? (
            <>
              <input
                id={inputId}
                type="file"
                accept="image/*"
                capture="environment"
                className="peer sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // Clear the field so the same shot twice still fires a change.
                  event.target.value = "";
                  if (file) record("photo", file);
                }}
              />
              <QuantityField inline label="How many bottles?" value={here} onChange={setHere} range={ADD_RANGE} />
              <label
                htmlFor={inputId}
                className={`${PRIMARY} cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky`}
              >
                Take the photo
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={SECONDARY} disabled={!canRepeat} onClick={() => record("same")}>
                  Same wine as the last one
                </button>
                <button type="button" className={SECONDARY} onClick={() => record("skip")}>
                  Skip this place
                </button>
                <button type="button" className={SKIP} onClick={() => skipTo(below ?? "end")}>
                  {below ? "Skip to the next row" : "Skip to the end"}
                </button>
                {across && (
                  <button type="button" className={SKIP} onClick={() => skipTo(across)}>
                    Skip to the other side
                  </button>
                )}
              </div>
            </>
          ) : (
            <Link href="/cabinet" className={PRIMARY}>
              See the cabinet
            </Link>
          )}
          <div className="flex items-center justify-between">
            <button type="button" className={QUIET} disabled={!canGoBack(walk)} onClick={backOne}>
              Back one
            </button>
            {hasRoom && (
              <select
                aria-label="Go to a row"
                value=""
                className="min-h-11 w-28 appearance-none bg-transparent text-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
                onChange={(event) => {
                  const row = section.rows.find((one) => String(one.id) === event.target.value);
                  if (row) skipToRow(row);
                }}
              >
                <option value="" disabled>
                  Go to a row…
                </option>
                {section.rows.map((row) => {
                  const held = heldIn(row, walk, occupants);
                  return (
                    <option key={row.id} value={row.id} disabled={held >= rowCapacity(row)}>
                      Row {row.number} · {held >= rowCapacity(row) ? "full" : `${held} of ${rowCapacity(row)}`}
                    </option>
                  );
                })}
              </select>
            )}
            {stop || pending.length > 0 ? (
              <Link href="/cabinet" className={QUIET}>
                Pause, finish later
              </Link>
            ) : (
              <button type="button" className={QUIET} onClick={startAgain}>
                Walk another rack
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
