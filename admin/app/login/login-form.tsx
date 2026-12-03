"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { sendSignInLink, signInWithGoogle, type LoginState } from "./actions";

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
      <p className="lede">Use your 2CI Google account, or get a link by email.</p>
      {notice && (
        <div className="notice notice-error" style={{ marginTop: 20 }} role="alert">
          {notice}
        </div>
      )}
      <form action={signInWithGoogle}>
        <GoogleButton />
      </form>
      <div className="login-or" aria-hidden="true">
        <span>or</span>
      </div>
      <form action={action} style={{ marginTop: 0 }}>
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
          />
        </div>
        {state.status === "error" && (
          <div className="notice notice-error" role="alert">
            {state.message}
          </div>
        )}
        <button className="btn btn-secondary" disabled={pending}>
          {pending ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>
    </div>
  );
}

function GoogleButton() {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-google" disabled={pending}>
      <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
      {pending ? "Opening Google…" : "Sign in with Google"}
    </button>
  );
}
