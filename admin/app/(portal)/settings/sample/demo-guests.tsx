"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { addDemoGuest, removeDemoGuest, resendDemoGuestInvite, type GuestState } from "./sample-actions";

export type DemoGuest = { id: string; name: string; email: string; signedIn: boolean };

function GuestRow({ guest }: { guest: DemoGuest }) {
  const [note, setNote] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <li className="guest">
      <div className="guest-who">
        <strong>{guest.name}</strong>
        <span>{guest.email}</span>
      </div>
      <span className={`guest-status${guest.signedIn ? " is-in" : ""}`}>
        {guest.signedIn ? "Signed in" : "Hasn’t signed in yet"}
      </span>
      <div className="guest-actions">
        {!guest.signedIn && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pending}
            onClick={() => start(async () => setNote(await resendDemoGuestInvite(guest.id)))}
          >
            {pending ? "Sending…" : "Resend invite"}
          </button>
        )}
        <ConfirmButton
          className="btn btn-secondary btn-sm"
          title={`Remove ${guest.name}?`}
          body={`${guest.name} won’t be able to sign in to 2CI any more. Real members never saw them, so nothing else changes.`}
          confirmLabel="Remove"
          action={async () => setNote(await removeDemoGuest(guest.id))}
        >
          Remove
        </ConfirmButton>
      </div>
      {note && (note.ok || note.error) && (
        <p className={`notice ${note.error ? "notice-error" : "notice-ok"} guest-note`} role="status">
          {note.error ?? note.ok}
        </p>
      )}
    </li>
  );
}

/** Friends and family who see the sample network with their own login. */
export function DemoGuests({ guests }: { guests: DemoGuest[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<GuestState, FormData>(addDemoGuest, {});

  useEffect(() => {
    if (state.sentAt) form.current?.reset();
  }, [state.sentAt]);

  return (
    <div className="card card-pad demo-guests">
      <h3>Guests</h3>
      <p className="hint">
        Friends and family who can try the app. They sign in with their own email and a code, and see only the sample
        network.
      </p>
      {guests.length > 0 && (
        <ul className="guest-list">
          {guests.map((g) => (
            <GuestRow key={g.id} guest={g} />
          ))}
        </ul>
      )}
      <form ref={form} action={action} className="guest-form">
        <div className="field">
          <label htmlFor="guest-name">Name</label>
          <input id="guest-name" name="name" className="input" maxLength={80} autoComplete="off" required />
        </div>
        <div className="field">
          <label htmlFor="guest-email">Email</label>
          <input id="guest-email" name="email" type="email" className="input" maxLength={200} autoComplete="off" required />
        </div>
        <button className="btn btn-primary" disabled={pending}>
          {pending ? "Adding…" : "Add and invite"}
        </button>
      </form>
      <div aria-live="polite">
        {!pending && state.error && <p className="notice notice-error">{state.error}</p>}
        {!pending && state.ok && <p className="notice notice-ok">{state.ok}</p>}
      </div>
    </div>
  );
}
