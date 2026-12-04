"use client";

import { startTransition, useActionState, useRef, useState, type FormEvent } from "react";
import type { EventState } from "./actions";
import type { Cohort } from "@/lib/types";
import { EVENT_KINDS, EVENT_KIND_LABEL, type EventKind } from "@/lib/event-shared";
import { EVENT_ZONES, plural } from "@/lib/format";
import { DateField, TimeField } from "@/components/date-picker";

export type EventValues = {
  kind: EventKind;
  title: string;
  details: string;
  date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
  time_zone: string;
  place: string;
  address: string;
  video_url: string;
  for_everyone: boolean;
  rsvp_enabled: boolean;
  cohorts: string[];
  areas: string[];
  council: boolean;
  members: string[];
};

type Person = { id: string; name: string; cohort: number | null; area: string; role: string };

const KIND_HINT: Record<EventKind, string> = {
  cohort_session: "The in-person days of a cohort.",
  cohort_call: "A cohort's video call. Monthly calls are set up below the event list.",
  open_circle: "An Open Circle gathering.",
  dinner: "A dinner, often for one metro area.",
  gathering: "Anything bigger, like the Back Room.",
  other: "Anything else.",
};

export function EventForm({
  action,
  initial,
  status,
  isSeries,
  cohorts,
  areas,
  people,
  savedNotice,
}: {
  action: (state: EventState, form: FormData) => Promise<EventState>;
  initial: EventValues;
  status: "new" | "draft" | "published";
  isSeries: boolean;
  cohorts: Cohort[];
  areas: { area: string; count: number }[];
  people: Person[];
  savedNotice?: string;
}) {
  const [state, formAction, pending] = useActionState(action, savedNotice ? { ok: savedNotice } : {});
  const [kind, setKind] = useState<EventKind>(initial.kind);
  const [allDay, setAllDay] = useState(initial.all_day);
  const [date, setDate] = useState(initial.date);
  const [startTime, setStartTime] = useState(initial.start_time);
  const [everyone, setEveryone] = useState(initial.for_everyone);
  const [picked, setPicked] = useState({
    cohorts: initial.cohorts,
    areas: initial.areas,
    council: initial.council,
    members: initial.members,
  });
  const [filter, setFilter] = useState("");
  const confirm = useRef<HTMLDialogElement>(null);
  const err = state.fieldErrors ?? {};

  const toggle = (key: "cohorts" | "areas" | "members", value: string, on: boolean) =>
    setPicked((p) => ({ ...p, [key]: on ? [...p[key], value] : p[key].filter((v) => v !== value) }));

  // Who the picks reach, so Mark can see the audience before publishing.
  const reach = everyone
    ? people.length
    : people.filter(
        (p) =>
          p.role === "admin" ||
          picked.members.includes(p.id) ||
          (picked.council && p.role === "council") ||
          (p.area && picked.areas.includes(p.area)) ||
          cohorts.some((c) => picked.cohorts.includes(c.id) && c.number === p.cohort),
      ).length;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const data = new FormData(event.currentTarget, submitter);
    if (data.get("intent") === "publish" && !confirm.current?.open) {
      confirm.current?.showModal();
      return;
    }
    confirm.current?.close();
    startTransition(() => formAction(data));
  };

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
    <form onSubmit={onSubmit} className="card card-pad event-form" noValidate>
      <div className="grid-2">
        {!isSeries && (
          <div className="field">
            <label htmlFor="kind">Kind</label>
            <select id="kind" name="kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
              {EVENT_KINDS.filter((k) => k !== "cohort_call" || kind === "cohort_call").map((k) => (
                <option key={k} value={k}>
                  {EVENT_KIND_LABEL[k]}
                </option>
              ))}
            </select>
            {note("kind", KIND_HINT[kind])}
          </div>
        )}
        <div className={`field${isSeries ? " span-2" : ""}`}>
          <label htmlFor="title">Name</label>
          <input id="title" name="title" className="input" defaultValue={initial.title} maxLength={120} placeholder="Dallas dinner" autoComplete="off" {...invalid("title")} />
          {note("title")}
        </div>

        <div className="field span-2">
          <label htmlFor="details">Details</label>
          <textarea
            id="details"
            name="details"
            className="textarea"
            rows={4}
            defaultValue={initial.details}
            placeholder="What it is, who'll be there, anything to bring."
            {...invalid("details")}
          />
          {note("details", "Optional. Members see this on the event.")}
        </div>

        <h2 className="form-section span-2">When</h2>
        <div className="field">
          <label htmlFor="date">{allDay ? "First day" : "Day"}</label>
          <DateField id="date" name="date" value={date} onChange={setDate} invalid={invalid("date")} />
          {note("date")}
        </div>
        {allDay ? (
          <div className="field">
            <label htmlFor="end_date">Last day</label>
            <DateField
              id="end_date"
              name="end_date"
              defaultValue={initial.end_date}
              min={date || undefined}
              openTo={date || undefined}
              placeholder="Same day"
              clearable
              invalid={invalid("end_date")}
            />
            {note("end_date")}
          </div>
        ) : (
          <div className="field">
            <label htmlFor="time_zone">Time zone</label>
            <select id="time_zone" name="time_zone" className="select" defaultValue={initial.time_zone}>
              {EVENT_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </select>
            {note("time_zone", "Where it happens. Members see that local time.")}
          </div>
        )}
        {!allDay && (
          <>
            <div className="field">
              <label htmlFor="start_time">Starts</label>
              <TimeField id="start_time" name="start_time" value={startTime} onChange={setStartTime} placeholder="6:30 PM" invalid={invalid("start_time")} />
              {note("start_time")}
            </div>
            <div className="field">
              <label htmlFor="end_time">Ends</label>
              <TimeField id="end_time" name="end_time" defaultValue={initial.end_time} after={startTime || undefined} placeholder="Optional" invalid={invalid("end_time")} />
              {note("end_time", "Optional.")}
            </div>
          </>
        )}
        {allDay && <input type="hidden" name="time_zone" value={initial.time_zone} />}
        <label className="toggle span-2">
          <input type="checkbox" name="all_day" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          All day, or several days (like a cohort session)
        </label>

        <h2 className="form-section span-2">Where</h2>
        <div className="field">
          <label htmlFor="place">Place</label>
          <input id="place" name="place" className="input" defaultValue={initial.place} placeholder="Guard and Grace" {...invalid("place")} />
          {note("place", "Leave blank for a video call.")}
        </div>
        <div className="field">
          <label htmlFor="address">Address</label>
          <input id="address" name="address" className="input" defaultValue={initial.address} placeholder="1801 California St, Denver" {...invalid("address")} />
          {note("address", "Optional. Members can tap it for directions.")}
        </div>
        <div className="field span-2">
          <label htmlFor="video_url">Video link</label>
          <input id="video_url" name="video_url" className="input" defaultValue={initial.video_url} placeholder="zoom.us/j/…" autoComplete="off" {...invalid("video_url")} />
          {note("video_url", "Optional. Shows a Join button on the day.")}
        </div>

        {!isSeries && (
          <>
            <h2 className="form-section span-2">Who it&rsquo;s for</h2>
            <fieldset className="field span-2 bare">
              <legend className="sr-only">Audience</legend>
              <div className="checks">
                <label className="check">
                  <input type="radio" name="audience_mode" value="all" checked={everyone} onChange={() => setEveryone(true)} />
                  <span>Everyone</span>
                </label>
                <label className="check">
                  <input type="radio" name="audience_mode" value="some" checked={!everyone} onChange={() => setEveryone(false)} />
                  <span>Pick who</span>
                </label>
              </div>
              {everyone && <p className="hint">Every member sees it.</p>}
            </fieldset>

            {!everyone && (
              <div className="span-2 audience">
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
                  <legend className="label">People</legend>
                  <input className="input people-filter" placeholder="Find someone" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Find someone" />
                  <div className="checks people-checks">
                    {shownPeople.map((p) => (
                      <label key={p.id} className="check">
                        <input type="checkbox" name="members" value={p.id} checked={picked.members.includes(p.id)} onChange={(e) => toggle("members", p.id, e.target.checked)} />
                        <span>{p.name}</span>
                      </label>
                    ))}
                    {/* Keep picks that the search hides. */}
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
              Reaches {plural(reach, "member")}, counting admins.
            </p>
          </>
        )}

        <label className="toggle span-2">
          <input type="checkbox" name="rsvp_enabled" defaultChecked={initial.rsvp_enabled} />
          Ask for RSVPs (Going or Can&rsquo;t make it). Members see who&rsquo;s going.
        </label>
      </div>

      <div className="form-actions" style={{ marginTop: 24 }}>
        {status === "published" ? (
          <button className="btn btn-primary" name="intent" value="save" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        ) : (
          <>
            <button className="btn btn-primary" name="intent" value="publish" disabled={pending}>
              Publish
            </button>
            <button className="btn btn-quiet" name="intent" value="draft" disabled={pending}>
              {pending ? "Saving…" : "Save draft"}
            </button>
          </>
        )}
        <div aria-live="polite">
          {state.ok && !pending && <span className="notice notice-ok">{state.ok}</span>}
          {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
        </div>
      </div>
      {status === "published" && <p className="hint" style={{ marginTop: 10 }}>Changing the day or time tells everyone it&rsquo;s for.</p>}

      <dialog ref={confirm} className="confirm" aria-labelledby="confirm-publish-title">
        <div className="confirm-body">
          <h2 id="confirm-publish-title">Publish this event?</h2>
          <p>
            It shows up in the app for {everyone ? "every member" : plural(reach, "member")}, and they get a notification
            if they have event notifications on. You can change or cancel it later, but not unsend the notification.
          </p>
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => confirm.current?.close()}>
            Not yet
          </button>
          <button className="btn btn-primary" name="intent" value="publish" disabled={pending}>
            Publish
          </button>
        </div>
      </dialog>
    </form>
  );
}
