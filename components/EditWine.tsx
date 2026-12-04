"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import type { WineDetails } from "@/lib/ai/types";
import { QuantityField } from "@/components/QuantityField";
import { type FormValues, WineMainFields, WineMoreFields, toForm, toPayload } from "@/components/WineFields";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";
import { CELLAR_RANGE, parseQuantity } from "@/lib/wines/quantity";
import { PageHeading } from "@/components/PageHeading";

type EditWineProps = {
  wineId: number;
  wine: WineDetails;
  bottlesInCellar: number;
};

type Reply = {
  wine?: WineDetails;
  bottlesInCellar?: number;
  error?: string;
  fields?: WineFieldErrors;
  quantity?: string;
};

const SAVE_FAILED = "That did not save. Try again.";
const LOOK_AGAIN = "Some details need another look.";

/** Change any detail of a wine already on the list, and how many bottles of it there are. */
export function EditWine({ wineId, wine, bottlesInCellar }: EditWineProps) {
  const [values, setValues] = useState<FormValues>(() => toForm(wine));
  const [quantity, setQuantity] = useState(String(bottlesInCellar));
  /** The count as last saved, so lowering it can be pointed out before it is saved. */
  const [savedCount, setSavedCount] = useState(bottlesInCellar);
  const [errors, setErrors] = useState<WineFieldErrors>({});
  const [quantityError, setQuantityError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setNotice(null);
    setValues((previous) => ({ ...previous, [key]: value }));
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    const parsed = parseWineDetails(toPayload(values));
    const count = parseQuantity(quantity, CELLAR_RANGE);
    setErrors(parsed.ok ? {} : parsed.errors);
    setQuantityError(count.ok ? undefined : count.error);
    if (!parsed.ok || !count.ok) {
      setNotice(LOOK_AGAIN);
      return;
    }
    setNotice(null);
    setSaving(true);
    try {
      const response = await fetch(`/api/wines/${wineId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wine: parsed.wine, bottlesInCellar: count.quantity }),
      });
      const result = (await response.json().catch(() => null)) as Reply | null;
      if (!response.ok || !result?.wine || typeof result.bottlesInCellar !== "number") {
        setErrors(result?.fields ?? {});
        setQuantityError(typeof result?.quantity === "string" ? result.quantity : undefined);
        throw new Error(result?.error ?? SAVE_FAILED);
      }
      // Show what was stored: trimmed text, tidied grapes.
      setValues(toForm(result.wine));
      setQuantity(String(result.bottlesInCellar));
      setSavedCount(result.bottlesInCellar);
      setNotice("Saved.");
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  const typed = parseQuantity(quantity, CELLAR_RANGE);
  const removing = typed.ok && typed.quantity < savedCount ? savedCount - typed.quantity : 0;

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <PageHeading>Change this wine</PageHeading>
      <p className="text-sm text-ink/80">
        Changes apply to every bottle of this wine.
      </p>

      <WineMainFields values={values} errors={errors} set={set} />
      <QuantityField
        label="Bottles in the cellar"
        value={quantity}
        onChange={(value) => {
          setNotice(null);
          setQuantity(value);
        }}
        range={CELLAR_RANGE}
        error={quantityError}
        hint={
          removing > 0
            ? `Saving takes ${removing === 1 ? "1 bottle" : `${removing} bottles`} off the list without logging ${removing === 1 ? "it" : "them"} as opened.`
            : "For fixing a miscount."
        }
        disabled={saving}
      />
      <WineMoreFields values={values} errors={errors} set={set} />

      <Link
        href={`/wines/${wineId}/window`}
        className="flex min-h-12 items-center justify-center rounded-card border border-mist bg-white px-4 text-base font-medium text-burgundy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/40"
      >
        Drinking window
      </Link>

      <Link href="/" className="mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2">
        Back to the start
      </Link>

      {/* Stays within reach of a thumb however long the form is. */}
      <div className="sticky bottom-0 -mx-6 flex flex-col items-center gap-2 border-t border-mist bg-canvas px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p role="status" className="text-center text-sm font-medium text-burgundy empty:hidden">
          {saving ? "Saving…" : notice}
        </p>
        <button
          type="submit"
          disabled={saving}
          className="flex min-h-14 w-full items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90 disabled:opacity-60"
        >
          Save changes
        </button>
      </div>
    </form>
  );
}
