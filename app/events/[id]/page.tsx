import Link from "next/link";
import { countOf } from "@/lib/cellar/list";
import { getDb } from "@/lib/db";
import { eventView } from "@/lib/events/events";

export const metadata = { title: "Event" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type EventPageProps = { params: Promise<{ id: string }> };

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const stars = (rating: number) => "★".repeat(rating) + "☆".repeat(5 - rating);

/** One event and the bottles opened at it: /events/3. */
export default async function EventPage({ params }: EventPageProps) {
  const { id } = await params;
  const event = /^[1-9]\d{0,14}$/.test(id) ? eventView(getDb(), Number(id)) : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-4 pb-10">
      <Link href="/events" className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky">
        Back to events
      </Link>
      {event ? (
        <>
          <div className="flex flex-col gap-1 text-left">
            <h1 className="text-2xl font-semibold break-words text-burgundy">{event.name}</h1>
            <p className="text-base text-ink/80 tabular-nums">{event.day}</p>
          </div>
          {event.note && <p className="text-base break-words whitespace-pre-line text-ink">{event.note}</p>}

          <section aria-labelledby="opened-heading" className="flex flex-col gap-2 rounded-card border border-mist bg-white p-4 text-left">
            <h2 id="opened-heading" className="text-lg font-semibold text-burgundy">
              Bottles opened
            </h2>
            {event.bottles.length === 0 ? (
              <p className="text-sm text-ink/80">No bottles yet. Change the event to add what was opened.</p>
            ) : (
              <>
                <p className="text-sm text-ink/80 tabular-nums">{countOf(event.bottles.length, "bottle")}</p>
                <ul className="flex flex-col">
                  {event.bottles.map((bottle) => (
                    <li key={bottle.bottleId}>
                      <Link href={`/wines/${bottle.wineId}`} className={`flex min-h-11 flex-col justify-center py-1 ${FOCUS}`}>
                        <span className="text-base break-words text-sky underline underline-offset-2">{bottle.wine}</span>
                        {bottle.rating !== null && bottle.rating >= 1 && bottle.rating <= 5 && (
                          <span className="text-sm text-ink/80">
                            <span aria-hidden="true">{stars(bottle.rating)}</span>
                            <span className="sr-only">Rated {bottle.rating} out of 5</span>
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <Link
            href={`/events/${event.id}/edit`}
            className={`flex min-h-12 items-center justify-center rounded-card border border-mist bg-white px-4 text-center text-base font-medium text-burgundy active:bg-mist/40 ${FOCUS}`}
          >
            Change this event
          </Link>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          <h1 className="text-2xl font-semibold text-burgundy">That event is not on the list</h1>
          <p className="text-base text-ink/80">It may have been deleted on another phone.</p>
        </div>
      )}
    </main>
  );
}
