"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { AlreadyInCellar, identityOf, useUnplaced } from "@/components/AlreadyInCellar";
import { PaidField } from "@/components/PaidField";
import { QuantityField } from "@/components/QuantityField";
import { AddedResearch } from "@/components/ResearchNote";
import { PlaceStep } from "@/components/PlaceStep";
import {
  EMPTY_FORM,
  type FormValues,
  WineMainFields,
  WineMoreFields,
  toPayload,
} from "@/components/WineFields";
import { type ExistingChoice, allotUnplaced, saveWords } from "@/lib/cabinet/unplaced";
import { describeWine } from "@/lib/wines/describe";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";
import { PageHeading } from "@/components/PageHeading";
import { parsePaid } from "@/lib/value/money";
import { addedWords } from "@/lib/cellar/added";

type Saved = { wineId: number; wine: string; matched: boolean; added: number; found: number; bottleIds: number[]; bottlesInCellar: number };

const SAVE_FAILED = "That did not save. Try again.";
const LOOK_FIRST = "This wine may already be in the cellar. Choose which bottle it is, then save.";
const LOOK_AGAIN = "Some details need another look.";

const PRIMARY =
  "flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60";
const SECOND =
  "flex min-h-12 w-full items-center justify-center rounded-card border border-mist bg-white px-6 text-base font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/40";
const QUIET = "mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2";

/** Add a bottle by typing: the same details as a label read, with no photo. */
export function ManualAdd({ researchPollMs }: { /** How often the saved screen asks whether the research has arrived. For tests. */ researchPollMs?: number } = {}) {
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [quantity, setQuantity] = useState("1");
  const [errors, setErrors] = useState<WineFieldErrors>({});
  const [quantityError, setQuantityError] = useState<string | undefined>();
  const [paid, setPaid] = useState("");
  const [paidError, setPaidError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);

  // Bottles of this wine already in the cellar with no place: these may be some of them.
  const unplaced = useUnplaced();
  const [choice, setChoice] = useState<ExistingChoice>("existing");
  const typedCount = parseQuantity(quantity, ADD_RANGE);
  const total = typedCount.ok ? typedCount.quantity : 1;
  const [here] = allotUnplaced(unplaced.wines, [{ wine: identityOf(values), count: total, choice }]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const parsed = parseWineDetails(toPayload(values));
    const count = parseQuantity(quantity, ADD_RANGE);
    const cost = parsePaid(paid);
    setErrors(parsed.ok ? {} : parsed.errors);
    setQuantityError(count.ok ? undefined : count.error);
    setPaidError(cost.ok ? undefined : cost.error);
    if (!parsed.ok || !count.ok || !cost.ok) {
      setNotice(LOOK_AGAIN);
      return;
    }
    setNotice(null);
    setSaving(true);
    if (!unplaced.known) {
      // The list had not arrived, so the choice was never on the screen. Show it before saving, not after.
      const late = await unplaced.load();
      if (late && allotUnplaced(late, [{ wine: parsed.wine, count: count.quantity, choice }])[0].offer > 0) {
        setNotice(LOOK_FIRST);
        setSaving(false);
        return;
      }
    }
    try {
      const response = await fetch("/api/wines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wine: parsed.wine,
          quantity: count.quantity,
          ...(here.use > 0 ? { existing: true } : {}),
          ...(cost.cents === null ? {} : { paid: cost.cents / 100 }),
        }),
      });
      const result = (await response.json().catch(() => null)) as
        | (Partial<Saved> & { error?: string; fields?: WineFieldErrors; quantity?: string; paid?: string })
        | null;
      if (!response.ok || typeof result?.wineId !== "number" || typeof result.bottlesInCellar !== "number") {
        setErrors(result?.fields ?? {});
        setQuantityError(typeof result?.quantity === "string" ? result.quantity : undefined);
        setPaidError(typeof result?.paid === "string" ? result.paid : undefined);
        throw new Error(result?.error ?? SAVE_FAILED);
      }
      setSaved({
        wineId: result.wineId,
        wine: describeWine(parsed.wine),
        matched: Boolean(result.matched),
        added: result.added ?? count.quantity,
        found: typeof result.found === "number" ? result.found : 0,
        bottleIds: Array.isArray(result.bottleIds) ? result.bottleIds.filter((id): id is number => typeof id === "number") : [],
        bottlesInCellar: result.bottlesInCellar,
      });
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  function another() {
    setValues(EMPTY_FORM);
    setQuantity("1");
    setErrors({});
    setQuantityError(undefined);
    setPaid("");
    setPaidError(undefined);
    setNotice(null);
    setChoice("existing");
    setSaved(null);
    void unplaced.load();
  }

  if (saved) {
    return (
      <section className="flex flex-col gap-5 pb-10" aria-live="polite">
        <PageHeading>{saved.added === 0 && saved.found > 0 ? "Already in your cellar" : "Added to the cellar"}</PageHeading>
        <p className="text-base text-ink">{saved.wine}</p>
        <p className="text-base text-ink/80">{addedWords(saved)}</p>
        <AddedResearch wineId={saved.wineId} pollMs={researchPollMs} />
        <PlaceStep bottles={saved.bottleIds.map((bottleId) => ({ bottleId, wineId: saved.wineId, group: "typed" }))} />
        <button type="button" className={PRIMARY} onClick={another}>
          Add another by hand
        </button>
        <Link href={`/wines/${saved.wineId}`} className={SECOND}>
          See it in the cellar
        </Link>
        <Link href={`/wines/${saved.wineId}/edit`} className={QUIET}>
          Change this wine
        </Link>
        <Link href="/" className={QUIET}>
          Back to the start
        </Link>
      </section>
    );
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <PageHeading>Add a bottle by hand</PageHeading>
      <p className="text-sm text-ink/80">
        No photo needed. Producer, wine and vintage are enough; the rest can wait.
      </p>

      <WineMainFields values={values} errors={errors} set={set} />
      <AlreadyInCellar offer={here.offer} count={total} choice={choice} onChange={setChoice} />
      <QuantityField
        label="How many bottles?"
        value={quantity}
        onChange={setQuantity}
        range={ADD_RANGE}
        error={quantityError}
        disabled={saving}
      />
      <WineMoreFields values={values} errors={errors} set={set} />
      <PaidField
        label={quantity.trim() === "1" ? "What you paid (optional)" : "What you paid for each (optional)"}
        value={paid}
        onChange={setPaid}
        error={paidError}
        disabled={saving}
      />

      <Link href="/import" className={QUIET}>
        Bring in a cellar from another app
      </Link>
      <Link href="/" className={QUIET}>
        Not now
      </Link>

      {/* Stays within reach of a thumb however long the form is. */}
      <div className="sticky bottom-0 -mx-6 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
          {saving ? "Adding to the cellar…" : notice}
        </p>
        <button type="submit" disabled={saving} className={PRIMARY}>
          {here.use > 0 ? saveWords(total, here.use) : "Add to the cellar"}
        </button>
      </div>
    </form>
  );
}
