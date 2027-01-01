"use client";

import { useActionState } from "react";
import { saveOneOnOneSettings, syncCalendlyNow, type OneOnOneState } from "./actions";

export function OneOnOneForm({ bookingUrl, councilUrl, nudgeDays, missedDays }: { bookingUrl: string; councilUrl: string; nudgeDays: number; missedDays: number }) {
  const [state, action, pending] = useActionState<OneOnOneState, FormData>(saveOneOnOneSettings, {});
  const [syncState, sync, syncing] = useActionState<OneOnOneState>(syncCalendlyNow, {});
  return (
    <>
      <form action={action}>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="booking_url">Calendly page members book</label>
            <input id="booking_url" name="booking_url" className="input" defaultValue={bookingUrl} autoComplete="off" />
            <p className="hint">The Book button opens this, with their name and email filled in.</p>
          </div>
          <div className="field">
            <label htmlFor="council_url">Calendly page Council books</label>
            <input id="council_url" name="council_url" className="input" defaultValue={councilUrl} autoComplete="off" />
            <p className="hint">Council gets a meeting, not coaching. Leave it empty to turn Council booking off.</p>
          </div>
          <div className="field">
            <label htmlFor="nudge_days">Nudge after</label>
            <div className="inline-fields">
              <input id="nudge_days" name="nudge_days" type="number" min={0} max={365} className="input input-short" defaultValue={nudgeDays} />
              <span className="muted">days without a 1:1</span>
            </div>
            <p className="hint">One friendly push that opens your Calendly, sent at 10 AM Eastern. 0 turns it off.</p>
          </div>
          <div className="field">
            <label htmlFor="missed_days">What you missed after</label>
            <div className="inline-fields">
              <input id="missed_days" name="missed_days" type="number" min={0} max={365} className="input input-short" defaultValue={missedDays} />
              <span className="muted">days away from the app</span>
            </div>
            <p className="hint">One quiet push naming who posted and their next event, at most monthly. 0 turns it off.</p>
          </div>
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
      <form action={sync} className="form-actions" style={{ marginTop: 12 }}>
        <button className="btn btn-quiet btn-sm" disabled={syncing}>
          {syncing ? "Syncing…" : "Sync Calendly now"}
        </button>
        <div aria-live="polite">
          {syncState.ok && !syncing && <span className="notice notice-ok">{syncState.ok}</span>}
          {syncState.error && !syncing && <span className="notice notice-error">{syncState.error}</span>}
        </div>
      </form>
    </>
  );
}
