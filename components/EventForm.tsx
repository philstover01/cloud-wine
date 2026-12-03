"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, INPUT } from "@/components/WineFields";
import { MAX_NOTE_LENGTH } from "@/lib/cellar/consumed-details";
import { countOf } from "@/lib/cellar/list";
import { type EventErrors, MAX_EVENT_NAME_LENGTH, parseEventDetails } from "@/lib/events/details";
import type { EventChoices, EventView } from "@/lib/events/events";

type EventFormProps = {
  /** The event being changed; left out for a new one. */
  event?: EventView;
  /** Drunk bottles that belong to no event yet, and wines in the cellar. */
  choices: EventChoices;
  /** Today as "2026-12-02": the day a new event starts on, and the latest the date field offers. */
  today: string;
};

type Reply = { event?: { id: number }; error?: string; fields?: EventErrors } | null;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY_BUTTON = `flex min-h-12 items-center justify-center rounded-card bg-burgundy px-4 text-center text-base font-medium text-canvas active:opacity-90 disabled:opacity-60 ${FOCUS}`;
const QUIET_BUTTON = `flex min-h-12 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy active:bg-mist/40 disabled:opacity-60 ${FOCUS}`;
const STEP_BUTTON = `flex h-11 w-11 shrink-0 items-center justify-center rounded-card border border-mist bg-white text-xl font-medium text-burgundy active:bg-mist/40 disabled:opacity-40 ${FOCUS}`;
const CHECK_ROW = "flex min-h-11 items-center gap-3 py-1 text-base text-ink";
const CHECKBOX = "h-6 w-6 shrink-0 accent-burgundy";

const DID_NOT_SAVE = "That did not save. Try again.";

/**
 * An event: its name, its day, a note, and the bottles opened at it. Bottles
 * already marked as drunk are ticked; bottles still in the cellar are picked
 * by wine and marked as drunk on the day of the event when it is saved.
 */
export function EventForm({ event, choices, today }: EventFormProps) {
  const router = useRouter();
  const [name, setName] = useState(event?.name ?? "");
  const [date, setDate] = useState(event?.date ?? today);
  const [note, setNote] = useState(event?.note ?? "");
  // Drunk bottles: the event's own start ticked, the others do not.
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(event?.bottles.map((bottle) => bottle.bottleId)));
  // From the cellar: how many of each wine.
  const [opened, setOpened] = useState<Map<number, number>>(new Map());
  const [errors, setErrors] = useState<EventErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /** Something was changed: what was said about it no longer holds. */
  const edited = (field: keyof EventErrors) => {
    setNotice(null);
    setErrors((previous) => (previous[field] ? { ...previous, [field]: undefined } : previous));
  };

  const tick = (id: number, on: boolean) => {
    edited("bottles");
    setTicked((previous) => {
      const next = new Set(previous);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const setCount = (wineId: number, count: number) => {
    edited("bottles");
    setOpened((previous) => {
      const next = new Map(previous);
      if (count <= 0) next.delete(wineId);
      else next.set(wineId, count);
      return next;
    });
  };

  const notPicked = choices.cellar.filter((wine) => !opened.has(wine.wineId));
  const picked = choices.cellar.filter((wine) => opened.has(wine.wineId));

  async function send(method: "POST" | "PUT" | "DELETE", body?: unknown): Promise<Reply> {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(event ? `/api/events/${event.id}` : "/api/events", {
        method,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const reply = (await response.json().catch(() => null)) as Reply;
      if (!response.ok) {
        setErrors(reply?.fields ?? {});
        setNotice(reply?.error ?? DID_NOT_SAVE);
        return null;
      }
      return reply ?? {};
    } catch {
      setNotice(DID_NOT_SAVE);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save(submitted: FormEvent) {
    submitted.preventDefault();
    const body = {
      name,
      date,
      note,
      bottleIds: [...ticked],
      open: [...opened].map(([wineId, bottles]) => ({ wineId, bottles })),
    };
    const checked = parseEventDetails(body);
    if (!checked.ok) {
      setErrors(checked.errors);
      setNotice("Some details need another look.");
      return;
    }
    setErrors({});
    const reply = await send(event ? "PUT" : "POST", body);
    if (!reply) return;
    router.push(`/events/${reply.event?.id ?? event?.id ?? ""}`);
    router.refresh();
  }

  async function remove() {
    const reply = await send("DELETE");
    if (!reply) return;
    router.push("/events");
    router.refresh();
  }

  return (
    <form onSubmit={save} noValidate aria-label={event ? "Change this event" : "Save an event"} className="flex flex-col gap-4 text-left">
      <Field label="Name" hint="Sunday dinner, a birthday, friends over." error={errors.name}>
        {(props) => (
          <input {...props} type="text" autoComplete="off" maxLength={MAX_EVENT_NAME_LENGTH} value={name} onChange={(e) => (edited("name"), setName(e.target.value))} className={INPUT} />
        )}
      </Field>
      <Field label="Day" error={errors.date}>
        {(props) => <input {...props} type="date" max={today} value={date} onChange={(e) => (edited("date"), setDate(e.target.value))} className={INPUT} />}
      </Field>
      <Field label="Note" error={errors.note}>
        {(props) => (
          <textarea {...props} rows={3} maxLength={MAX_NOTE_LENGTH} value={note} onChange={(e) => (edited("note"), setNote(e.target.value))} className={`${INPUT} py-2`} />
        )}
      </Field>

      <fieldset className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4">
        <legend className="px-1 text-lg font-semibold text-burgundy">Bottles opened</legend>
        {errors.bottles && (
          <p role="alert" className="text-sm font-medium text-burgundy">
            {errors.bottles}
          </p>
        )}

        {event && event.bottles.length > 0 && (
          <div className="flex flex-col">
            <h3 className="text-sm font-semibold text-ink">At this event</h3>
            <p className="text-sm text-ink/70">Untick a bottle to take it out. It stays marked as drunk.</p>
            {event.bottles.map((bottle) => (
              <label key={bottle.bottleId} className={CHECK_ROW}>
                <input type="checkbox" checked={ticked.has(bottle.bottleId)} onChange={(e) => tick(bottle.bottleId, e.target.checked)} className={CHECKBOX} />
                <span className="min-w-0 break-words">{bottle.wine}</span>
              </label>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">From the cellar</h3>
          {choices.cellar.length === 0 ? (
            <p className="text-sm text-ink/70">There is nothing in the cellar now.</p>
          ) : (
            <>
              <p className="text-sm text-ink/70">These are marked as drunk on the day of the event when you save.</p>
              {picked.map((wine) => {
                const count = opened.get(wine.wineId) ?? 0;
                return (
                  <div key={wine.wineId} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 text-base break-words text-ink">{wine.wine}</span>
                    <button type="button" onClick={() => setCount(wine.wineId, count - 1)} aria-label={`One fewer of ${wine.wine}`} className={STEP_BUTTON}>
                      −
                    </button>
                    <span aria-label={`${countOf(count, "bottle")} of ${wine.wine}`} className="w-6 text-center text-base font-semibold text-ink tabular-nums">
                      {count}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCount(wine.wineId, count + 1)}
                      disabled={count >= wine.bottles}
                      aria-label={`One more of ${wine.wine}`}
                      className={STEP_BUTTON}
                    >
                      +
                    </button>
                  </div>
                );
              })}
              {notPicked.length > 0 && (
                <label className="flex flex-col gap-1">
                  <span className="sr-only">Add a wine from the cellar</span>
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value !== "") setCount(Number(e.target.value), 1);
                    }}
                    className={INPUT}
                  >
                    <option value="">Add a wine from the cellar</option>
                    {notPicked.map((wine) => (
                      <option key={wine.wineId} value={wine.wineId}>
                        {wine.wine} ({wine.bottles})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
        </div>

        {choices.drunk.length > 0 && (
          <div className="flex flex-col">
            <h3 className="text-sm font-semibold text-ink">Already marked as drunk</h3>
            {choices.drunk.map((bottle) => (
              <label key={bottle.bottleId} className={CHECK_ROW}>
                <input type="checkbox" checked={ticked.has(bottle.bottleId)} onChange={(e) => tick(bottle.bottleId, e.target.checked)} className={CHECKBOX} />
                <span className="flex min-w-0 flex-col">
                  <span className="break-words">{bottle.wine}</span>
                  {bottle.drunkDay && <span className="text-sm text-ink/70 tabular-nums">Drunk {bottle.drunkDay}</span>}
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <div role="status" className="empty:hidden">
        {notice && <p className="text-sm font-medium text-burgundy">{notice}</p>}
      </div>

      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={`${PRIMARY_BUTTON} flex-1`}>
          {event ? "Save the changes" : "Save the event"}
        </button>
        <Link href={event ? `/events/${event.id}` : "/events"} className={`${QUIET_BUTTON} flex-1`}>
          Not now
        </Link>
      </div>

      {event &&
        (deleting ? (
          <div className="flex flex-col gap-2 rounded-card border border-mist bg-white p-4">
            <p className="text-base text-ink">Delete this event? Its bottles stay marked as drunk.</p>
            <div className="flex gap-2">
              <button type="button" onClick={remove} disabled={busy} className={`${PRIMARY_BUTTON} flex-1`}>
                Yes, delete it
              </button>
              <button type="button" onClick={() => setDeleting(false)} disabled={busy} className={`${QUIET_BUTTON} flex-1`}>
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setDeleting(true)} disabled={busy} className={QUIET_BUTTON}>
            Delete this event
          </button>
        ))}
    </form>
  );
}
