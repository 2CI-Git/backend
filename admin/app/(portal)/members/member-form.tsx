"use client";

import { keepFieldsOnSubmit } from "@/components/use-keep-form";

import { useActionState, useState } from "react";
import type { FormState } from "./actions";
import type { Cohort, Role } from "@/lib/types";
import { MAX_CHALLENGES, MAX_GOALS, ROLE_LABEL, ROLES } from "@/lib/types";

type Option = { id: string; name: string; is_active: boolean };

export type MemberFormValues = {
  name: string;
  email: string;
  role: Role;
  cohortIds: string[];
  title: string;
  company: string;
  city: string;
  state: string;
  area?: string;
  profile_headline: string;
  linkedin_url: string;
  phone_number: string;
  hide_phone: boolean;
  challengeIds: string[];
  goalIds: string[];
};

const EMPTY: MemberFormValues = {
  name: "",
  email: "",
  role: "member",
  cohortIds: [],
  title: "",
  company: "",
  city: "",
  state: "",
  profile_headline: "",
  linkedin_url: "",
  phone_number: "",
  hide_phone: false,
  challengeIds: [],
  goalIds: [],
};

export function MemberForm({
  action,
  initial = EMPTY,
  cohorts,
  challenges,
  goals,
  submitLabel,
  savedNotice,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  initial?: MemberFormValues;
  cohorts: Cohort[];
  challenges: Option[];
  goals: Option[];
  submitLabel: string;
  savedNotice?: string;
}) {
  const [state, formAction, pending] = useActionState(action, savedNotice ? { ok: savedNotice } : {});
  const [picked, setPicked] = useState({ challenges: initial.challengeIds, goals: initial.goalIds });
  const err = state.fieldErrors ?? {};

  const toggle = (kind: "challenges" | "goals", id: string, on: boolean) =>
    setPicked((p) => ({ ...p, [kind]: on ? [...p[kind], id] : p[kind].filter((x) => x !== id) }));

  const fieldProps = (name: string) => ({
    id: name,
    name,
    "aria-invalid": err[name] ? true : undefined,
    "aria-describedby": err[name] ? `${name}-error` : undefined,
  });
  const fieldError = (name: string) =>
    err[name] ? (
      <p className="hint" id={`${name}-error`} style={{ color: "var(--maroon)" }}>
        {err[name]}
      </p>
    ) : null;

  return (
    <form onSubmit={keepFieldsOnSubmit(formAction)} className="card card-pad" noValidate>
      <div className="grid-2">
        <h2 className="form-section span-2" style={{ marginTop: 0 }}>Profile</h2>
        <div className="field">
          <label htmlFor="name">Full name</label>
          <input className="input" {...fieldProps("name")} defaultValue={initial.name} autoComplete="off" required />
          {fieldError("name")}
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input className="input" type="email" {...fieldProps("email")} defaultValue={initial.email} autoComplete="off" required />
          {fieldError("email") ?? <p className="hint">Their invite and sign-in links go here.</p>}
        </div>

        <div className="field">
          <label htmlFor="title">Title</label>
          <input className="input" {...fieldProps("title")} defaultValue={initial.title} placeholder="VP Operations" />
        </div>
        <div className="field">
          <label htmlFor="company">Company</label>
          <input className="input" {...fieldProps("company")} defaultValue={initial.company} />
        </div>

        <div className="field span-2">
          <label htmlFor="profile_headline">Headline</label>
          <input
            className="input"
            {...fieldProps("profile_headline")}
            defaultValue={initial.profile_headline}
            placeholder="One line on what they're working on"
          />
        </div>

        <h2 className="form-section span-2">Membership</h2>
        <div className="field">
          <label htmlFor="role">Role</label>
          <select className="select" {...fieldProps("role")} defaultValue={initial.role}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          {fieldError("role") ?? <p className="hint">Admins can sign in to this portal.</p>}
        </div>
        <div className="field hide-sm" aria-hidden="true" />

        <fieldset className="field span-2" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label" style={{ marginBottom: 4 }}>
            Cohorts
          </legend>
          <p className="hint" style={{ marginBottom: 10 }}>
            Pick every cohort they&rsquo;re part of. They get each one&rsquo;s private space, calls, and events.
          </p>
          <div className="checks">
            {cohorts.map((c) => (
              <label key={c.id} className="check">
                <input type="checkbox" name="cohorts" value={c.id} defaultChecked={initial.cohortIds.includes(c.id)} />
                <span>
                  {c.emoji ? `${c.emoji} ` : ""}Cohort {c.number} · {c.name}
                </span>
              </label>
            ))}
          </div>
          {fieldError("cohorts")}
        </fieldset>

        <h2 className="form-section span-2">Location and contact</h2>
        <div className="field">
          <label htmlFor="city">City</label>
          <input className="input" {...fieldProps("city")} defaultValue={initial.city} placeholder="Dallas" />
          {initial.area ? <p className="hint">Grouped under {initial.area} in the directory.</p> : null}
        </div>
        <div className="field">
          <label htmlFor="state">State</label>
          <input className="input" {...fieldProps("state")} defaultValue={initial.state} placeholder="TX" />
        </div>

        <div className="field">
          <label htmlFor="phone">Phone</label>
          <input className="input" type="tel" {...fieldProps("phone")} defaultValue={initial.phone_number} autoComplete="off" />
          <label className="toggle" style={{ marginTop: 6, fontWeight: 400, fontFamily: "var(--font-text)" }}>
            <input type="checkbox" name="hide_phone" defaultChecked={initial.hide_phone} />
            Hide from other members
          </label>
        </div>
        <div className="field">
          <label htmlFor="linkedin_url">LinkedIn</label>
          <input
            className="input"
            {...fieldProps("linkedin_url")}
            defaultValue={initial.linkedin_url}
            placeholder="linkedin.com/in/…"
          />
          {fieldError("linkedin_url")}
        </div>

        <h2 className="form-section span-2">Picks</h2>
        <fieldset className="field span-2" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label" style={{ marginBottom: 4 }}>
            The hard thing right now
          </legend>
          <p className="hint" style={{ marginBottom: 10 }}>
            Up to {MAX_CHALLENGES}. {picked.challenges.length} picked.
          </p>
          <div className="checks">
            {challenges.map((c) => {
              const on = picked.challenges.includes(c.id);
              const full = !on && picked.challenges.length >= MAX_CHALLENGES;
              return (
                <label key={c.id} className="check">
                  <input
                    type="checkbox"
                    name="challenges"
                    value={c.id}
                    checked={on}
                    disabled={full || (!c.is_active && !on)}
                    onChange={(e) => toggle("challenges", c.id, e.target.checked)}
                  />
                  <span>{c.name}</span>
                </label>
              );
            })}
          </div>
          {fieldError("challenges")}
        </fieldset>

        <fieldset className="field span-2" style={{ border: 0, padding: 0, margin: "8px 0 0" }}>
          <legend className="label" style={{ marginBottom: 4 }}>
            Goals
          </legend>
          <p className="hint" style={{ marginBottom: 10 }}>
            Up to {MAX_GOALS}. {picked.goals.length} picked.
          </p>
          <div className="checks">
            {goals.map((g) => {
              const on = picked.goals.includes(g.id);
              const full = !on && picked.goals.length >= MAX_GOALS;
              return (
                <label key={g.id} className="check">
                  <input
                    type="checkbox"
                    name="goals"
                    value={g.id}
                    checked={on}
                    disabled={full || (!g.is_active && !on)}
                    onChange={(e) => toggle("goals", g.id, e.target.checked)}
                  />
                  <span>{g.name}</span>
                </label>
              );
            })}
          </div>
          {fieldError("goals")}
        </fieldset>
      </div>

      <div className="form-actions" style={{ marginTop: 28 }}>
        <button className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
        <div aria-live="polite">
          {state.ok && !pending && <span className="notice notice-ok">{state.ok}</span>}
          {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
        </div>
      </div>
    </form>
  );
}
