"use client";

import { useActionState } from "react";
import { saveInviteLink, type InviteLinkState } from "./actions";

export function InviteLinkForm({ url }: { url: string }) {
  const [state, action, pending] = useActionState<InviteLinkState, FormData>(saveInviteLink, {});
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="testflight_url">TestFlight link</label>
        <input
          id="testflight_url"
          name="testflight_url"
          className="input"
          inputMode="url"
          defaultValue={state.typed ?? url}
          placeholder="https://testflight.apple.com/join/…"
          autoComplete="off"
        />
        <p className="hint">Clear this once 2CI is on the App Store, and invites switch to the App Store link.</p>
      </div>
      <div className="form-actions" style={{ marginTop: 16 }}>
        <button className="btn btn-primary btn-sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <div aria-live="polite">
          {state.ok && !pending && <span className="notice notice-ok">{state.ok}</span>}
          {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
        </div>
      </div>
    </form>
  );
}
