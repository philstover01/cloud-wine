import Link from "next/link";
import { EventForm } from "@/components/EventForm";
import { dayKey } from "@/lib/cellar/consumed-details";
import { getDb } from "@/lib/db";
import { eventChoices, eventView } from "@/lib/events/events";

export const metadata = { title: "Change this event" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type EditEventPageProps = { params: Promise<{ id: string }> };

/** Changing or deleting an event: /events/3/edit. */
export default async function EditEventPage({ params }: EditEventPageProps) {
  const { id } = await params;
  const db = getDb();
  const event = /^[1-9]\d{0,14}$/.test(id) ? eventView(db, Number(id)) : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-4 pb-10">
      <Link href={event ? `/events/${event.id}` : "/events"} className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky">
        {event ? "Back to the event" : "Back to events"}
      </Link>
      {event ? (
        <>
          <h1 className="text-2xl font-semibold text-burgundy">Change this event</h1>
          <EventForm event={event} choices={eventChoices(db)} today={dayKey(new Date())} />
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
