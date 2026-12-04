"use client";

import { useState, useTransition } from "react";
import { nudgePoll, pickOption, type PollActionState } from "./actions";

export type ResultColumn = { id: string; top: string; bottom: string; long: string; yes: number; best: boolean; picked: boolean };
export type ResultRow = { id: string; name: string; answered: boolean; none: boolean; yes: string[] };

export function PollResults({
  pollId,
  columns,
  rows,
  open,
  unanswered,
  canNudge,
}: {
  pollId: string;
  columns: ResultColumn[];
  rows: ResultRow[];
  open: boolean;
  unanswered: string[];
  canNudge: boolean;
}) {
  const [state, setState] = useState<PollActionState>({});
  const [confirming, setConfirming] = useState<ResultColumn | null>(null);
  const [pending, start] = useTransition();
  const answered = rows.filter((r) => r.answered).length;

  const pick = (c: ResultColumn) =>
    start(async () => {
      setState(await pickOption(pollId, c.id));
      setConfirming(null);
    });
  const nudge = () => start(async () => setState(await nudgePoll(pollId)));

  return (
    <div className="card poll-results">
      <div className="table-wrap">
        <table className="poll-grid">
          <thead>
            <tr>
              <th scope="col">Member</th>
              {columns.map((c) => (
                <th key={c.id} scope="col" className={c.best ? "best" : undefined}>
                  {c.top}
                  <span>{c.bottom}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.answered ? undefined : "quiet"}>
                <th scope="row">{r.name}</th>
                {r.answered && !r.none
                  ? columns.map((c) => (
                      <td key={c.id} className={c.best ? "best" : undefined}>
                        {r.yes.includes(c.id) ? <span className="yes" aria-label="Works">✓</span> : <span className="no" aria-label="Doesn't work">–</span>}
                      </td>
                    ))
                  : (
                      <td colSpan={columns.length} className="span-note">
                        {r.none ? "None of these work" : "Hasn't answered"}
                      </td>
                    )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Can make it</th>
              {columns.map((c) => (
                <td key={c.id} className={c.best ? "best" : undefined}>
                  {c.yes} of {answered}
                </td>
              ))}
            </tr>
            {open && (
              <tr>
                <td />
                {columns.map((c) => (
                  <td key={c.id} className={c.best ? "best" : undefined}>
                    <button type="button" className={`btn btn-sm ${c.best ? "btn-primary" : "btn-quiet"}`} disabled={pending} onClick={() => setConfirming(c)}>
                      Pick
                    </button>
                  </td>
                ))}
              </tr>
            )}
          </tfoot>
        </table>
      </div>

      {confirming && (
        <div className="poll-confirm" role="alertdialog" aria-labelledby="pick-title">
          <p id="pick-title">
            <strong>Pick {confirming.long}?</strong> Everyone asked gets a push with the time. This can&rsquo;t be undone from here, though you can still edit the event after.
          </p>
          <div className="form-actions">
            <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => pick(confirming)}>
              {pending ? "Picking…" : "Pick this time"}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" disabled={pending} onClick={() => setConfirming(null)}>
              Not yet
            </button>
          </div>
        </div>
      )}

      {open && unanswered.length > 0 && (
        <div className="poll-foot">
          <span>
            <strong>{unanswered.length === 1 ? "1 hasn't answered." : `${unanswered.length} haven't answered.`}</strong> One nudge push, at most once a day.
          </span>
          <button type="button" className="btn btn-quiet btn-sm" disabled={pending || !canNudge} onClick={nudge}>
            {canNudge ? `Nudge ${unanswered.length === 1 ? unanswered[0] : unanswered.length <= 3 ? unanswered.join(", ").replace(/, ([^,]*)$/, " and $1") : `${unanswered.length} people`}` : "Nudged today"}
          </button>
        </div>
      )}
      <div aria-live="polite" className="poll-status">
        {state.ok && !pending && <span className="notice notice-ok">{state.ok}</span>}
        {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
      </div>
    </div>
  );
}
