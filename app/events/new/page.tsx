import Link from "next/link";
import { EventForm } from "@/components/EventForm";
import { dayKey } from "@/lib/cellar/consumed-details";
import { getDb } from "@/lib/db";
import { eventChoices } from "@/lib/events/events";

export const metadata = { title: "Save an event" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/** A new event: /events/new. */
export default function NewEventPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-4 pb-10">
      <Link href="/events" className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky">
        Back to events
      </Link>
      <h1 className="text-2xl font-semibold text-burgundy">Save an event</h1>
      <EventForm choices={eventChoices(getDb())} today={dayKey(new Date())} />
    </main>
  );
}
