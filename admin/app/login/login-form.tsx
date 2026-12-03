"use client";

import { useActionState } from "react";
import { sendSignInLink, type LoginState } from "./actions";

export function LoginForm({ notice }: { notice?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendSignInLink, {
    status: "idle",
  });

  if (state.status === "sent") {
    return (
      <div aria-live="polite">
        <p className="eyebrow">Check your inbox</p>
        <h1>Your link is on its way</h1>
        <p className="lede">
          If {state.email} belongs to a 2CI admin, a sign-in link will arrive in a minute or two.
          Open it on this device.
        </p>
        <form action={action} style={{ marginTop: 28 }}>
          <input type="hidden" name="email" value={state.email} />
          <button className="btn btn-secondary" disabled={pending}>
            {pending ? "Sending…" : "Send it again"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div>
      <p className="eyebrow">Admin portal</p>
      <h1>Sign in</h1>
      <p className="lede">We&rsquo;ll email you a link. No password needed.</p>
      {notice && (
        <div className="notice notice-error" style={{ marginTop: 20 }} role="alert">
          {notice}
        </div>
      )}
      <form action={action}>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            className="input"
            autoComplete="email"
            defaultValue={state.email}
            required
            autoFocus
          />
        </div>
        {state.status === "error" && (
          <div className="notice notice-error" role="alert">
            {state.message}
          </div>
        )}
        <button className="btn btn-primary" disabled={pending}>
          {pending ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>
    </div>
  );
}
