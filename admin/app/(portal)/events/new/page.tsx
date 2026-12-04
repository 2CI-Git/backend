import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getCohorts } from "@/lib/data";
import { getAreas, getEvents } from "@/lib/events";
import { EventForm } from "../event-form";
import { saveEvent } from "../actions";
import { BLANK } from "../shared";
import { getPeople } from "../people";

export const metadata: Metadata = { title: "New event" };

export default async function NewEventPage() {
  const admin = await requireAdmin();
  const [events, cohorts, areas, people] = await Promise.all([getEvents(admin), getCohorts(admin), getAreas(admin), getPeople(admin)]);
  if (events === null) redirect("/events");

  return (
    <>
      <Link href="/events" className="back">
        ← Events
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">Events</p>
          <h1>New event</h1>
        </div>
      </header>
      <EventForm action={saveEvent.bind(null, null)} initial={BLANK} status="new" isSeries={false} cohorts={cohorts} areas={areas} people={people} />
    </>
  );
}
