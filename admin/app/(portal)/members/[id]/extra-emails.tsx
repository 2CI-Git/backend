"use client";

import { useActionState, useTransition } from "react";
import { addExtraEmail, removeExtraEmail, type ExtraEmailState } from "./email-actions";
import { keepFieldsOnSubmit } from "@/components/use-keep-form";

export type ExtraEmail = { id: string; email: string; confirmed_at: string | null };

export function ExtraEmails({ memberId, emails }: { memberId: string; emails: ExtraEmail[] }) {
  const [state, action, pending] = useActionState<ExtraEmailState, FormData>(addExtraEmail.bind(null, memberId), {});
  const [removing, startRemove] = useTransition();

  return (
    <section className="section extra-emails">
      <div className="section-head">
        <div>
          <h2>Other emails</h2>
          <p>
            Members see these on the profile, and Calendly bookings made with them count as this member&rsquo;s 1:1s. Members can add their own in
            the app and confirm them by email; ones you add here count right away.
          </p>
        </div>
      </div>
      <div className="card card-pad">
      {emails.length === 0 && <p className="muted small extra-email-empty">None yet.</p>}
      {emails.length > 0 && (
        <ul className="extra-email-list">
          {emails.map((e) => (
            <li key={e.id}>
              <span className="extra-email-address">{e.email}</span>
              <span className={`status ${e.confirmed_at ? "status-joined" : "status-invited"}`}>{e.confirmed_at ? "Confirmed" : "Waiting for them"}</span>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                disabled={removing}
                onClick={() => startRemove(() => removeExtraEmail(memberId, e.id))}
                aria-label={`Remove ${e.email}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {emails.length < 3 && (
        <form onSubmit={keepFieldsOnSubmit(action)} className="extra-email-add" key={state.ok}>
          <label htmlFor="extra-email" className="sr-only">
            Add an email
          </label>
          <input id="extra-email" name="email" type="email" className="input" placeholder="name@company.com" autoComplete="off" required />
          <button className="btn btn-secondary btn-sm" disabled={pending}>
            {pending ? "Adding…" : "Add email"}
          </button>
        </form>
      )}
      {state.error && <p className="hint hint-error">{state.error}</p>}
      {state.ok && <p className="hint">{state.ok}</p>}
      </div>
    </section>
  );
}
