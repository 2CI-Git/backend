"use client";

import { useActionState } from "react";
import { saveSeries, stopSeries, type SeriesState } from "./actions";
import { WEEKDAYS, WEEKS } from "@/lib/event-shared";
import { EVENT_ZONES } from "@/lib/format";
import type { Cohort } from "@/lib/types";
import { TimeField } from "@/components/date-picker";

export type SeriesValues = {
  title: string;
  week_of_month: number;
  weekday: number;
  local_time: string;
  duration_minutes: number;
  time_zone: string;
  video_url: string;
};

export function SeriesForm({ cohort, initial, active }: { cohort: Cohort; initial: SeriesValues; active: boolean }) {
  const [state, action, pending] = useActionState<SeriesState, FormData>(saveSeries.bind(null, cohort.id), {});
  const id = `s-${cohort.number}`;
  return (
    <form action={action}>
      <div className="grid-2">
        <div className="field span-2">
          <label htmlFor={`${id}-title`}>Name</label>
          <input id={`${id}-title`} name="title" className="input" defaultValue={initial.title} maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-week`}>Every month on the</label>
          <div className="inline-fields">
            <select id={`${id}-week`} name="week_of_month" className="select" defaultValue={initial.week_of_month} aria-label="Which week">
              {WEEKS.map((w) => (
                <option key={w.value} value={w.value}>
                  {w.label}
                </option>
              ))}
            </select>
            <select name="weekday" className="select" defaultValue={initial.weekday} aria-label="Day of the week">
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${id}-time`}>At</label>
          <div className="inline-fields">
            <TimeField id={`${id}-time`} name="local_time" defaultValue={initial.local_time} placeholder="12:00 PM" className="picker-grow" />
            <select name="time_zone" className="select" defaultValue={initial.time_zone} aria-label="Time zone">
              {EVENT_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.short === "MT" && z.id === "America/Phoenix" ? "Arizona" : z.short}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${id}-length`}>Length</label>
          <select id={`${id}-length`} name="duration_minutes" className="select" defaultValue={initial.duration_minutes}>
            {[30, 45, 60, 75, 90, 120].map((m) => (
              <option key={m} value={m}>
                {m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-video`}>Video link</label>
          <input id={`${id}-video`} name="video_url" className="input" defaultValue={initial.video_url} placeholder="zoom.us/j/…" autoComplete="off" />
        </div>
      </div>
      <div className="form-actions" style={{ marginTop: 16 }}>
        <button className="btn btn-primary btn-sm" disabled={pending}>
          {pending ? "Saving…" : active ? "Save pattern" : "Start monthly calls"}
        </button>
        {active && (
          <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={() => stopSeries(cohort.id)}>
            Stop monthly calls
          </button>
        )}
        <div aria-live="polite">
          {state.ok && !pending && <span className="notice notice-ok">{state.ok}</span>}
          {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
        </div>
      </div>
      <p className="series-note">
        Calls appear in the app six months ahead, for this cohort only. Setting up or changing the pattern sends no
        notifications. To move or cancel one month, open that call in the list above.
      </p>
    </form>
  );
}
