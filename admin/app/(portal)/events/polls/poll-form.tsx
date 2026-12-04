"use client";

import { useActionState, useState } from "react";
import { createPoll, type PollState } from "./actions";
import type { Cohort } from "@/lib/types";
import { EVENT_KINDS, EVENT_KIND_LABEL, WEEKDAYS, WEEKS, type EventKind } from "@/lib/event-shared";
import { EVENT_ZONES, plural } from "@/lib/format";
import { DateField, TimeField } from "@/components/date-picker";

type Person = { id: string; name: string; cohort: number | null; area: string; role: string };
type Purpose = "new" | "pattern" | "move";
export type MovableEvent = { id: string; label: string };

const PURPOSES: { value: Purpose; label: string; hint: string }[] = [
  { value: "new", label: "A new event", hint: "Like a Dallas dinner while you're in town. The time you pick becomes the event, for the same people." },
  { value: "pattern", label: "A cohort's monthly call", hint: "Offer patterns like \"2nd Tuesday at noon\". The one you pick becomes the cohort's monthly call." },
  { value: "move", label: "Move an event", hint: "Offer new times for one upcoming event. The one you pick moves it, and everyone it's for hears the new time." },
];

function inAWeek() {
  const d = new Date(Date.now() + 7 * 86_400_000);
  return d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

export function PollForm({
  cohorts,
  areas,
  people,
  events,
  initialPurpose,
  initialCohort,
  initialEvent,
}: {
  cohorts: Cohort[];
  areas: { area: string; count: number }[];
  people: Person[];
  events: MovableEvent[];
  initialPurpose: Purpose;
  initialCohort?: string;
  initialEvent?: string;
}) {
  const [state, action, pending] = useActionState<PollState, FormData>(createPoll, {});
  const [purpose, setPurpose] = useState<Purpose>(initialPurpose);
  const [kind, setKind] = useState<EventKind>("dinner");
  const [count, setCount] = useState(3);
  const [everyone, setEveryone] = useState(false);
  const [picked, setPicked] = useState({ cohorts: [] as string[], areas: [] as string[], council: false, members: [] as string[] });
  const [filter, setFilter] = useState("");
  const err = state.fieldErrors ?? {};

  const toggle = (key: "cohorts" | "areas" | "members", value: string, on: boolean) =>
    setPicked((p) => ({ ...p, [key]: on ? [...p[key], value] : p[key].filter((v) => v !== value) }));

  // Who gets asked (admins see polls but aren't asked).
  const reach = everyone
    ? people.filter((p) => p.role !== "admin").length
    : people.filter(
        (p) =>
          picked.members.includes(p.id) ||
          (picked.council && p.role === "council") ||
          (p.area && picked.areas.includes(p.area)) ||
          cohorts.some((c) => picked.cohorts.includes(c.id) && c.number === p.cohort),
      ).length;

  const note = (name: string, hint?: React.ReactNode) =>
    err[name] ? (
      <p className="hint hint-error" id={`${name}-error`}>
        {err[name]}
      </p>
    ) : hint ? (
      <p className="hint">{hint}</p>
    ) : null;
  const invalid = (name: string) => (err[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});
  const shownPeople = people.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <form action={action} className="card card-pad event-form" noValidate>
      <div className="grid-2">
        <fieldset className="field span-2 bare">
          <legend className="label">What&rsquo;s it for?</legend>
          <div className="checks">
            {PURPOSES.map((p) => (
              <label key={p.value} className="check">
                <input type="radio" name="purpose" value={p.value} checked={purpose === p.value} onChange={() => setPurpose(p.value)} />
                <span>{p.label}</span>
              </label>
            ))}
          </div>
          <p className="hint">{PURPOSES.find((p) => p.value === purpose)?.hint}</p>
        </fieldset>

        {purpose === "new" && (
          <>
            <div className="field">
              <label htmlFor="kind">Kind</label>
              <select id="kind" name="kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
                {EVENT_KINDS.filter((k) => k !== "cohort_call").map((k) => (
                  <option key={k} value={k}>
                    {EVENT_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
              {note("kind")}
            </div>
            <div className="field">
              <label htmlFor="title">Name</label>
              <input id="title" name="title" className="input" maxLength={120} placeholder="Dinner with Mark in Dallas" autoComplete="off" {...invalid("title")} />
              {note("title")}
            </div>
            <div className="field">
              <label htmlFor="place">Place</label>
              <input id="place" name="place" className="input" maxLength={200} placeholder="Nick & Sam's (or leave blank for now)" autoComplete="off" {...invalid("place")} />
              {note("place")}
            </div>
            <div className="field">
              <label htmlFor="duration_minutes">Length</label>
              <select id="duration_minutes" name="duration_minutes" className="select" defaultValue={120}>
                {[30, 45, 60, 90, 120, 150, 180].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="address">Address</label>
              <input id="address" name="address" className="input" maxLength={300} autoComplete="off" {...invalid("address")} />
              {note("address")}
            </div>
            <div className="field">
              <label htmlFor="video_url">Video link</label>
              <input id="video_url" name="video_url" className="input" placeholder="For a call: zoom.us/j/…" autoComplete="off" {...invalid("video_url")} />
              {note("video_url")}
            </div>

            <h2 className="form-section span-2">Who to ask</h2>
            <fieldset className="field span-2 bare">
              <legend className="sr-only">Who to ask</legend>
              <div className="checks">
                <label className="check">
                  <input type="radio" name="audience_mode" value="some" checked={!everyone} onChange={() => setEveryone(false)} />
                  <span>Pick who</span>
                </label>
                <label className="check">
                  <input type="radio" name="audience_mode" value="all" checked={everyone} onChange={() => setEveryone(true)} />
                  <span>Everyone</span>
                </label>
              </div>
            </fieldset>
            {!everyone && (
              <div className="span-2 audience">
                {areas.length > 0 && (
                  <fieldset className="field bare">
                    <legend className="label">Metro areas</legend>
                    <div className="checks">
                      {areas.map((a) => (
                        <label key={a.area} className="check">
                          <input type="checkbox" name="areas" value={a.area} checked={picked.areas.includes(a.area)} onChange={(e) => toggle("areas", a.area, e.target.checked)} />
                          <span>
                            {a.area} <em className="check-count">{a.count}</em>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                <fieldset className="field bare">
                  <legend className="label">Cohorts</legend>
                  <div className="checks">
                    {cohorts.map((c) => (
                      <label key={c.id} className="check">
                        <input type="checkbox" name="cohorts" value={c.id} checked={picked.cohorts.includes(c.id)} onChange={(e) => toggle("cohorts", c.id, e.target.checked)} />
                        <span>
                          {c.emoji ? `${c.emoji} ` : ""}Cohort {c.number}
                        </span>
                      </label>
                    ))}
                    <label className="check">
                      <input type="checkbox" name="council" checked={picked.council} onChange={(e) => setPicked((p) => ({ ...p, council: e.target.checked }))} />
                      <span>Council</span>
                    </label>
                  </div>
                </fieldset>
                <fieldset className="field bare">
                  <legend className="label">People</legend>
                  <input className="input people-filter" placeholder="Find someone" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Find someone" />
                  <div className="checks people-checks">
                    {shownPeople.map((p) => (
                      <label key={p.id} className="check">
                        <input type="checkbox" name="members" value={p.id} checked={picked.members.includes(p.id)} onChange={(e) => toggle("members", p.id, e.target.checked)} />
                        <span>{p.name}</span>
                      </label>
                    ))}
                    {picked.members
                      .filter((id) => !shownPeople.some((p) => p.id === id))
                      .map((id) => (
                        <input key={id} type="hidden" name="members" value={id} />
                      ))}
                  </div>
                </fieldset>
                {note("audience")}
              </div>
            )}
            <p className="hint span-2 reach" aria-live="polite">
              Asks {plural(reach, "member")}.
            </p>
          </>
        )}

        {purpose === "pattern" && (
          <div className="field span-2">
            <label htmlFor="cohort_id">Cohort</label>
            <select id="cohort_id" name="cohort_id" className="select" defaultValue={initialCohort ?? ""} {...invalid("cohort_id")}>
              <option value="" disabled>
                Pick a cohort
              </option>
              {cohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.emoji ? `${c.emoji} ` : ""}Cohort {c.number}
                  {c.city ? ` · ${c.city}` : ""}
                </option>
              ))}
            </select>
            {note("cohort_id", "Everyone in the cohort is asked. Picking a pattern replaces the cohort's current one, from the next call on.")}
          </div>
        )}

        {purpose === "move" && (
          <div className="field span-2">
            <label htmlFor="event_id">Event</label>
            <select id="event_id" name="event_id" className="select" defaultValue={initialEvent ?? ""} {...invalid("event_id")}>
              <option value="" disabled>
                Pick the event to move
              </option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                </option>
              ))}
            </select>
            {note("event_id", "Everyone the event is for is asked.")}
          </div>
        )}

        <h2 className="form-section span-2">Times to offer</h2>
        <div className="field span-2">
          <label htmlFor="time_zone">Time zone for these times</label>
          <select id="time_zone" name="time_zone" className="select" defaultValue={purpose === "new" ? "America/Chicago" : "America/New_York"} style={{ maxWidth: 240 }}>
            {EVENT_ZONES.map((z) => (
              <option key={z.id} value={z.id}>
                {z.label}
              </option>
            ))}
          </select>
          <p className="hint">Members see video calls in their own time zone, and in-person times as local time.</p>
        </div>
        {Array.from({ length: count }, (_, i) => (
          <div key={`${purpose}-${i}`} className="field span-2 poll-option">
            <span className="label">Option {i + 1}</span>
            {purpose === "pattern" ? (
              <div className="inline-fields">
                <select name={`week_${i}`} className="select" defaultValue="" aria-label={`Option ${i + 1} week`}>
                  <option value="" disabled>
                    Week
                  </option>
                  {WEEKS.map((w) => (
                    <option key={w.value} value={w.value}>
                      {w.label}
                    </option>
                  ))}
                </select>
                <select name={`weekday_${i}`} className="select" defaultValue="2" aria-label={`Option ${i + 1} day`}>
                  {WEEKDAYS.map((d, n) => (
                    <option key={d} value={n}>
                      {d}
                    </option>
                  ))}
                </select>
                <TimeField id={`time_${i}`} name={`time_${i}`} placeholder="12:00 PM" className="picker-grow" />
              </div>
            ) : (
              <div className="inline-fields">
                <DateField id={`date_${i}`} name={`date_${i}`} />
                <TimeField id={`time_${i}`} name={`time_${i}`} placeholder="7:00 PM" className="picker-grow" />
              </div>
            )}
            {note(`option_${i}`)}
          </div>
        ))}
        <div className="span-2 form-actions">
          {count < 4 && (
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCount((c) => c + 1)}>
              Add a time
            </button>
          )}
          {count > 2 && (
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCount((c) => c - 1)}>
              Remove the last one
            </button>
          )}
        </div>
        {note("options")}

        <h2 className="form-section span-2">The ask</h2>
        <div className="field span-2">
          <label htmlFor="note">A line for them (optional)</label>
          <textarea id="note" name="note" className="input" rows={2} maxLength={500} placeholder="I'm in Dallas the week of Jan 18. Which night works?" {...invalid("note")} />
          {note("note", purpose === "new" ? "It also becomes the event's description." : undefined)}
        </div>
        <div className="field">
          <label htmlFor="closes_on">Answers close</label>
          <DateField id="closes_on" name="closes_on" defaultValue={inAWeek()} />
          {note("closes_on", "You can pick a time before then.")}
        </div>
      </div>

      <div className="form-actions" style={{ marginTop: 20 }}>
        <button className="btn btn-primary" disabled={pending}>
          {pending ? "Sending…" : "Ask them"}
        </button>
        <span className="hint">Sends one push to everyone asked.</span>
        <div aria-live="polite">{state.error && !pending && <span className="notice notice-error">{state.error}</span>}</div>
      </div>
    </form>
  );
}
