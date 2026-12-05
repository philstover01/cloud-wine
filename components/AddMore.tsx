"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { PlaceStep } from "@/components/PlaceStep";
import { QuantityField } from "@/components/QuantityField";
import { addedWords } from "@/lib/cellar/added";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY = `flex min-h-12 flex-1 items-center justify-center rounded-card bg-burgundy px-4 text-center text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
const SECOND = `flex min-h-12 flex-1 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy active:bg-mist/40 disabled:opacity-60 ${FOCUS}`;
const SAVE_FAILED = "That did not save. Try again.";

type Added = { added: number; bottleIds: number[]; bottlesInCellar: number; key: number };

/**
 * "Add more of this wine" on the wine page: more bottles of it, no photo
 * needed. The new bottles can be given places straight away, in consecutive
 * places from the one chosen.
 */
export function AddMore({ wineId }: { wineId: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState<Added | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    const count = parseQuantity(quantity, ADD_RANGE);
    setError(count.ok ? undefined : count.error);
    if (!count.ok) return;
    setSaving(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/wines/${wineId}/bottles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity: count.quantity }),
      });
      const result = (await response.json().catch(() => null)) as {
        added?: number;
        bottleIds?: number[];
        bottlesInCellar?: number;
        quantity?: string;
        error?: string;
      } | null;
      if (!response.ok || typeof result?.bottlesInCellar !== "number" || !Array.isArray(result.bottleIds)) {
        setError(typeof result?.quantity === "string" ? result.quantity : undefined);
        throw new Error(result?.error ?? SAVE_FAILED);
      }
      setAdded({
        added: result.added ?? count.quantity,
        bottleIds: result.bottleIds,
        bottlesInCellar: result.bottlesInCellar,
        key: Date.now(),
      });
      setOpen(false);
      setQuantity("1");
      router.refresh();
    } catch (cause) {
      setNotice(cause instanceof Error && cause.message ? cause.message : SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="add-more-heading" className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4 text-left">
      <h2 id="add-more-heading" className="text-lg font-semibold text-burgundy">
        Add more of this wine
      </h2>
      {added && (
        <p role="status" className="text-base text-ink">
          {addedWords({ added: added.added, matched: true, bottlesInCellar: added.bottlesInCellar })}
        </p>
      )}
      {added && (
        <PlaceStep
          key={added.key}
          bottles={added.bottleIds.map((bottleId) => ({ bottleId, wineId, group: `more-${added.key}` }))}
        />
      )}
      {open ? (
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <QuantityField
            label="How many bottles?"
            value={quantity}
            onChange={setQuantity}
            range={ADD_RANGE}
            error={error}
            disabled={saving}
          />
          <p role="status" className="text-sm font-medium text-burgundy empty:hidden">
            {saving ? "Adding to the cellar…" : notice}
          </p>
          <div className="flex flex-col gap-2">
            <button type="submit" disabled={saving} className={PRIMARY}>
              Add to the cellar
            </button>
            <button
              type="button"
              disabled={saving}
              className={SECOND}
              onClick={() => {
                setOpen(false);
                setError(undefined);
                setNotice(null);
              }}
            >
              Not now
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="text-sm text-ink/80">Bought more of it? No photo needed.</p>
          <button
            type="button"
            className={SECOND}
            onClick={() => {
              setOpen(true);
              setAdded(null);
            }}
          >
            Add bottles
          </button>
        </>
      )}
    </section>
  );
}
