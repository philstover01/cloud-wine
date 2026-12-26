"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useState } from "react";
import { AlreadyInCellar, identityOf, useUnplaced } from "@/components/AlreadyInCellar";
import { AddedResearch } from "@/components/ResearchNote";
import { PhotoActions } from "@/components/PhotoActions";
import { PlaceStep } from "@/components/PlaceStep";
import { PaidField } from "@/components/PaidField";
import { QuantityField } from "@/components/QuantityField";
import {
  EMPTY_FORM,
  type FormValues,
  WineMainFields,
  WineMoreFields,
  toForm,
  toPayload,
} from "@/components/WineFields";
import { type ExistingChoice, allotUnplaced, saveWords } from "@/lib/cabinet/unplaced";
import { readLabel } from "@/lib/labels/read";
import { type ReadFailure, TYPE_IT_IN, readFailedWords } from "@/lib/labels/reasons";
import { downscalePhoto } from "@/lib/photos/downscale";
import { discardPhoto, uploadPhoto } from "@/lib/photos/upload";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";
import { parsePaid } from "@/lib/value/money";
import { addedWords } from "@/lib/cellar/added";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";
import { PageHeading } from "@/components/PageHeading";

type ConfirmBottleProps = {
  /** The stored label photo, as returned by the upload: "2026/….jpg". */
  photoId: string;
  /** Replaced in tests. Shrinks a retaken photo in the browser before upload. */
  prepare?: (file: Blob) => Promise<Blob>;
  /** How often the saved screen asks whether the research has arrived. For tests. */
  researchPollMs?: number;
  /** The wait before the one automatic retry of a failed read. For tests. */
  retryMs?: number;
};

type Phase = "reading" | "editing" | "saving" | "saved";
/** What is under way besides reading and saving: a retake, or a cancel (or Remove, which is the same thing said beside the photo). */
type Busy = "retaking" | "cancelling" | "removing" | null;
type Saved = { wineId: number | null; bottleIds: number[]; added: number; found: number; matched: boolean; bottlesInCellar: number };

const SAVE_FAILED = "That did not save. Try again.";
const LOOK_FIRST = "This wine may already be in the cellar. Choose which bottle it is, then save.";
const RETAKE_FAILED = "That photo did not save. Try again.";
const CANCEL_FAILED = "That did not cancel. Try again.";
const REMOVE_FAILED = "That photo was not removed. Try again.";

// The app's quiet button: shorter than the main one, outlined, and still well over 44px to tap.
const SECOND_CHOICE =
  "flex min-h-12 flex-1 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy";

/**
 * The confirm screen. The label is read, every field is shown for editing with
 * the vintage flagged for a second look, and saving adds the bottle. There are
 * two other ways on: take the photo again, or cancel. Both remove the photo
 * that is not wanted. The page gives each photo its own copy of this screen
 * (`key`), so a retake starts from a fresh read.
 */
export function ConfirmBottle({ photoId, prepare = downscalePhoto, researchPollMs, retryMs }: ConfirmBottleProps) {
  const router = useRouter();
  const retakeId = useId();
  const [busy, setBusy] = useState<Busy>(null);
  const [phase, setPhase] = useState<Phase>("reading");
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [notice, setNotice] = useState<string | null>(null);
  // Why the label could not be read. Stays at the top of the form while the details are typed in.
  const [readProblem, setReadProblem] = useState<ReadFailure | null>(null);
  // Goes up by one for each "Read again" of the same photo.
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState<WineFieldErrors>({});
  const [paid, setPaid] = useState("");
  const [paidError, setPaidError] = useState<string | undefined>();
  // How many bottles this one photo stands for: three of the same wine, one photo.
  const [quantity, setQuantity] = useState("1");
  const [quantityError, setQuantityError] = useState<string | undefined>();
  const [saved, setSaved] = useState<Saved | null>(null);
  // Bottles of this wine already in the cellar with no place: this may be one of them.
  const unplaced = useUnplaced();
  const [choice, setChoice] = useState<ExistingChoice>("existing");

  useEffect(() => {
    const controller = new AbortController();
    void readLabel(photoId, { signal: controller.signal, retryMs }).then((read) => {
      if (controller.signal.aborted) return;
      // A label that did not read leaves whatever was typed as it is.
      if (read.ok) setValues(toForm(read.details));
      setReadProblem(read.ok ? null : read.failure);
      setPhase("editing");
    });
    return () => controller.abort();
  }, [photoId, attempt, retryMs]);

  function readAgain() {
    setNotice(null);
    setErrors({});
    setPhase("reading");
    setAttempt((count) => count + 1);
  }

  const typedCount = parseQuantity(quantity, ADD_RANGE);
  const total = typedCount.ok ? typedCount.quantity : 1;
  const [here] = allotUnplaced(unplaced.wines, [{ wine: identityOf(values), count: total, choice }]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const parsed = parseWineDetails(toPayload(values));
    const cost = parsePaid(paid);
    const count = parseQuantity(quantity, ADD_RANGE);
    setPaidError(cost.ok ? undefined : cost.error);
    setQuantityError(count.ok ? undefined : count.error);
    if (!parsed.ok || !cost.ok || !count.ok) {
      setErrors(parsed.ok ? {} : parsed.errors);
      setNotice("Some details need another look.");
      return;
    }
    setErrors({});
    setNotice(null);
    setPhase("saving");
    if (!unplaced.known) {
      // The list had not arrived, so the choice was never on the screen. Show it before saving, not after.
      const late = await unplaced.load();
      if (late && allotUnplaced(late, [{ wine: parsed.wine, count: count.quantity, choice }])[0].offer > 0) {
        setNotice(LOOK_FIRST);
        setPhase("editing");
        return;
      }
    }
    try {
      const response = await fetch("/api/bottles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoId,
          wine: parsed.wine,
          quantity: count.quantity,
          ...(here.use > 0 ? { existing: true } : {}),
          ...(cost.cents === null ? {} : { paid: cost.cents / 100 }),
        }),
      });
      const result = (await response.json().catch(() => null)) as
        | (Partial<Saved> & { bottleId?: number; error?: string; fields?: WineFieldErrors; paid?: string; quantity?: string })
        | null;
      if (!response.ok || typeof result?.bottlesInCellar !== "number") {
        setErrors(result?.fields ?? {});
        setPaidError(typeof result?.paid === "string" ? result.paid : undefined);
        setQuantityError(typeof result?.quantity === "string" ? result.quantity : undefined);
        throw new Error(result?.error ?? SAVE_FAILED);
      }
      setSaved({
        wineId: typeof result.wineId === "number" ? result.wineId : null,
        bottleIds: Array.isArray(result.bottleIds)
          ? result.bottleIds.filter((id): id is number => typeof id === "number")
          : typeof result.bottleId === "number"
            ? [result.bottleId]
            : [],
        added: typeof result.added === "number" ? result.added : count.quantity,
        found: typeof result.found === "number" ? result.found : 0,
        matched: Boolean(result.matched),
        bottlesInCellar: result.bottlesInCellar,
      });
      setPhase("saved");
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
      setPhase("editing");
    }
  }

  async function retake(file: File) {
    setBusy("retaking");
    setNotice(null);
    let next: string;
    try {
      next = await uploadPhoto(file, prepare);
    } catch (cause) {
      // The first photo is still here, and so is everything typed.
      setNotice(cause instanceof Error && cause.message ? cause.message : RETAKE_FAILED);
      setBusy(null);
      return;
    }
    // The new photo is safe, so the old one can go. If that fails the retake
    // still goes ahead: a stray file is better than a person stuck here.
    await discardPhoto(photoId);
    router.replace(`/add?photo=${next}`);
  }

  async function cancel(as: "cancelling" | "removing" = "cancelling") {
    setBusy(as);
    setNotice(null);
    if (await discardPhoto(photoId)) {
      router.replace("/");
      return;
    }
    setNotice(as === "removing" ? REMOVE_FAILED : CANCEL_FAILED);
    setBusy(null);
  }

  const waiting = busy !== null || phase === "saving";
  const progress =
    busy === "retaking"
      ? "Saving the new photo…"
      : busy === "cancelling"
        ? "Canceling…"
        : busy === "removing"
          ? "Removing the photo…"
          : phase === "saving"
            ? quantity.trim() === "1"
              ? "Adding the bottle…"
              : "Adding the bottles…"
            : null;

  // Side by side under the main button: within reach of a thumb, never mistaken for it.
  const otherWays = (
    <div className="flex w-full gap-2">
      <input
        id={retakeId}
        type="file"
        accept="image/*"
        capture="environment"
        className="peer sr-only"
        disabled={waiting}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Clear the field so taking the same shot twice still fires a change.
          event.target.value = "";
          if (file) void retake(file);
        }}
      />
      <label
        htmlFor={retakeId}
        className={`${SECOND_CHOICE} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky ${
          waiting ? "opacity-60" : "cursor-pointer active:bg-mist/40"
        }`}
      >
        Retake photo
      </label>
      <button
        type="button"
        onClick={() => void cancel()}
        disabled={waiting}
        className={`${SECOND_CHOICE} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/40 disabled:opacity-60`}
      >
        Cancel
      </button>
    </div>
  );

  const image = (
    // Served by our own signed-in-only route, so next/image is not used.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/photos/${photoId}`} alt="Label photo" className="h-full w-full object-cover" />
  );
  const photo = (
    <div className="mx-auto aspect-[3/4] w-40 overflow-hidden rounded-card border border-mist bg-white">{image}</div>
  );

  if (phase === "saved" && saved) {
    const wine = [values.producer.trim(), values.name.trim(), values.nonVintage ? "NV" : values.vintage.trim()]
      .filter(Boolean)
      .join(" ");
    return (
      <section className="flex flex-col gap-5 pb-10" aria-live="polite">
        <PageHeading>{saved.added === 0 && saved.found > 0 ? "Already in your cellar" : "Added to the cellar"}</PageHeading>
        {photo}
        <p className="text-base text-ink">{wine}</p>
        <p className="text-base text-ink/80">{addedWords(saved)}</p>
        {saved.wineId !== null && <AddedResearch wineId={saved.wineId} pollMs={researchPollMs} />}
        {saved.wineId !== null && saved.bottleIds.length > 0 && (
          <PlaceStep
            bottles={saved.bottleIds.map((bottleId) => ({ bottleId, wineId: saved.wineId!, group: photoId }))}
          />
        )}
        {/* Side by side, both within reach of a thumb; the main one keeps the Burgundy. */}
        <div className="flex gap-2">
          <Link
            href="/add"
            className="flex min-h-14 flex-1 items-center justify-center rounded-card bg-burgundy px-3 text-center text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90"
          >
            Add another bottle
          </Link>
          {saved.wineId !== null && (
            <Link
              href={`/wines/${saved.wineId}`}
              className="flex min-h-14 flex-1 items-center justify-center rounded-card border border-mist bg-white px-3 text-center text-base font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/40"
            >
              See it in the cellar
            </Link>
          )}
        </div>
        {saved.wineId !== null && (
          <Link
            href={`/wines/${saved.wineId}/edit`}
            className="mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2"
          >
            Change this wine
          </Link>
        )}
      </section>
    );
  }

  if (phase === "reading") {
    return (
      <section className="flex flex-col gap-5">
        <PageHeading>Check the label</PageHeading>
        {photo}
        <p role="status" className="text-base text-ink/80">
          {progress ?? notice ?? "Reading the label…"}
        </p>
        {otherWays}
      </section>
    );
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <PageHeading>Check the label</PageHeading>
      {readProblem ? (
        // First thing on the screen, above the empty fields: why they are empty, and what to do about it.
        <div className="flex items-start gap-3 rounded-card border border-mist bg-white p-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <div role="alert" className="flex flex-col gap-1">
              <p className="text-base text-ink">{readFailedWords(readProblem)}</p>
              <p className="text-sm text-ink/80">{TYPE_IT_IN}</p>
            </div>
            <PhotoActions
              disabled={waiting}
              onRetake={(file) => void retake(file)}
              onReadAgain={readAgain}
              onRemove={() => void cancel("removing")}
            />
          </div>
          <div className="order-first h-24 w-18 shrink-0 overflow-hidden rounded-card border border-mist">{image}</div>
        </div>
      ) : (
        photo
      )}
      {readProblem ? null : (
        <p className="text-sm text-ink/80">
          Change anything that does not match the bottle, then add it.
        </p>
      )}

      <AlreadyInCellar offer={here.offer} count={total} choice={choice} onChange={setChoice} />
      <WineMainFields values={values} errors={errors} set={set} />
      <WineMoreFields values={values} errors={errors} set={set} />
      <PaidField
        label={quantity.trim() === "1" ? "What you paid (optional)" : "What you paid for each (optional)"}
        value={paid}
        onChange={setPaid}
        error={paidError}
        disabled={waiting}
      />

      {/* Stays within reach of a thumb however long the form is. */}
      <div className="sticky bottom-0 -mx-6 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
          {progress ?? notice}
        </p>
        <QuantityField
          inline
          label="How many bottles?"
          value={quantity}
          onChange={setQuantity}
          range={ADD_RANGE}
          error={quantityError}
          disabled={waiting}
        />
        <button
          type="submit"
          disabled={waiting}
          className="flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60"
        >
          {here.use > 0 ? saveWords(total, here.use) : "Add to the cellar"}
        </button>
        {/* With a label that did not read, the same two are beside the photo at the top. */}
        {readProblem ? null : otherWays}
      </div>
    </form>
  );
}
