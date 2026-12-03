import Link from "next/link";
import { countOf } from "@/lib/cellar/list";
import { getDb } from "@/lib/db";
import { eventList } from "@/lib/events/events";

export const metadata = { title: "Events" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";

/** Every event, the latest first: /events. */
export default function EventsPage() {
  const events = eventList(getDb());
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-4 pb-10">
      <Link href="/" className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky">
        Back to the cellar
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-burgundy">Events</h1>
        <p className="text-base text-ink/80">Dinners and evenings, and what was opened.</p>
      </div>
      <Link
        href="/events/new"
        className={`flex min-h-12 items-center justify-center rounded-card bg-burgundy px-4 text-base font-medium text-canvas active:opacity-90 ${FOCUS}`}
      >
        Save an event
      </Link>
      {events.length === 0 ? (
        <p className="text-base text-ink/80">No events yet. Save one after a dinner to remember what you opened.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {events.map((event) => (
            <li key={event.id}>
              <Link
                href={`/events/${event.id}`}
                className={`flex flex-col rounded-card border border-mist bg-white p-3 text-left active:bg-mist/30 ${FOCUS}`}
              >
                <span className="text-base font-semibold break-words text-ink">{event.name}</span>
                <span className="text-sm text-ink/70 tabular-nums">
                  {event.day} · {event.bottles === 0 ? "no bottles" : countOf(event.bottles, "bottle")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
