"use client";

import { keepFieldsOnSubmit } from "@/components/use-keep-form";
import { DateField } from "@/components/date-picker";

import { useActionState, useState } from "react";
import { saveCohort, type CohortState } from "./actions";
import { COHORT_STATUS_LABEL, COHORT_STATUSES, type Cohort } from "@/lib/types";

export function CohortForm({ cohort, nextNumber }: { cohort?: Cohort; nextNumber?: number }) {
  const [state, action, pending] = useActionState<CohortState, FormData>(
    saveCohort.bind(null, cohort?.id ?? null),
    {},
  );
  const id = cohort?.id ?? "new";
  const [starts, setStarts] = useState(cohort?.starts_on ?? "");

  return (
    <form onSubmit={keepFieldsOnSubmit(action)} key={state.ok && !cohort ? state.ok : undefined}>
      <div className="grid-2">
        <div className="field">
          <label htmlFor={`${id}-number`}>Number</label>
          <input id={`${id}-number`} name="number" type="number" min={1} className="input" defaultValue={cohort?.number ?? nextNumber} required />
        </div>
        <div className="field">
          <label htmlFor={`${id}-status`}>Status</label>
          <select id={`${id}-status`} name="status" className="select" defaultValue={cohort?.status ?? "planned"}>
            {COHORT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {COHORT_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-name`}>Name</label>
          <input id={`${id}-name`} name="name" className="input" defaultValue={cohort?.name} placeholder="Park City Jun 2027" required />
        </div>
        <div className="field">
          <label htmlFor={`${id}-city`}>City</label>
          <input id={`${id}-city`} name="city" className="input" defaultValue={cohort?.city ?? ""} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-emoji`}>Emoji</label>
          <input id={`${id}-emoji`} name="emoji" className="input input-emoji" defaultValue={cohort?.emoji ?? ""} placeholder="🌵" autoComplete="off" />
          <p className="hint">Optional. Shows beside the cohort in the app, like {"\u{1F335}"} Scottsdale.</p>
        </div>
        <div className="field" aria-hidden="true" />
        <div className="field">
          <label htmlFor={`${id}-starts`}>First day</label>
          <DateField id={`${id}-starts`} name="starts_on" value={starts} onChange={setStarts} placeholder="Not set yet" clearable />
        </div>
        <div className="field">
          <label htmlFor={`${id}-ends`}>Last day</label>
          <DateField id={`${id}-ends`} name="ends_on" defaultValue={cohort?.ends_on ?? ""} min={starts || undefined} openTo={starts || undefined} placeholder="Not set yet" clearable />
          <p className="hint">Leave both blank until the dates are set.</p>
        </div>
      </div>
      <div className="form-actions" style={{ marginTop: 20 }}>
        <button className="btn btn-primary btn-sm" disabled={pending}>
          {pending ? "Saving…" : cohort ? "Save cohort" : "Add cohort"}
        </button>
        <div aria-live="polite">
          {state.ok && !pending && <span className="notice notice-ok">{state.ok}</span>}
          {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
        </div>
      </div>
    </form>
  );
}
