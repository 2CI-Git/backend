"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { finishBulkInvite, inviteInBulk } from "../actions";

export type Invitee = {
  id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  cohortIds: string[];
  cohortNumbers: number[];
  /** Already has an invite but hasn't signed in. */
  invited: boolean;
  invitedOn: string | null;
  /** Not in the directory until they're invited. */
  hidden: boolean;
};

type Send = { state: "waiting" | "sending" | "sent" | "skipped" | "failed"; note?: string };

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Sends invites one person at a time from the browser, so each row shows how
 * its own email went and a long list never runs into the server's time limit.
 */
export function BulkInvite({
  people: latest,
  cohorts,
  initialCohort,
  testflight,
}: {
  people: Invitee[];
  cohorts: { id: string; label: string; detail: string }[];
  initialCohort: string;
  testflight: boolean;
}) {
  // The list as it was on arrival: people stay on the page after their
  // invite goes, even when the server refreshes the roster underneath.
  const [people] = useState(latest);
  const options = cohorts.filter((c) => people.some((p) => p.cohortIds.includes(c.id)));
  const [cohort, setCohort] = useState(options.some((c) => c.id === initialCohort) ? initialCohort : "");
  const inGroup = (id: string) => people.filter((p) => !id || p.cohortIds.includes(id));
  const fresh = (id: string) => new Set(inGroup(id).filter((p) => !p.invited).map((p) => p.id));

  const [picked, setPicked] = useState(() => fresh(cohort));
  const [sends, setSends] = useState<Record<string, Send>>({});
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [halted, setHalted] = useState<string | null>(null);
  const stop = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);

  // Leaving the page ends the run after the invite already on its way.
  useEffect(() => {
    stop.current = false;
    return () => {
      stop.current = true;
    };
  }, []);
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const shown = inGroup(cohort);
  const done = (p: Invitee) => sends[p.id]?.state === "sent" || sends[p.id]?.state === "skipped";
  const open = shown.filter((p) => !done(p));
  const chosen = open.filter((p) => picked.has(p.id));
  const newOnes = shown.filter((p) => !p.invited);
  const again = shown.filter((p) => p.invited);
  const appearing = chosen.filter((p) => p.hidden).length;
  const repeats = chosen.filter((p) => p.invited).length;
  const tally = (state: Send["state"]) => Object.values(sends).filter((s) => s.state === state).length;
  const total = Object.keys(sends).length;
  const sent = tally("sent");
  const failed = tally("failed");
  const skipped = tally("skipped");

  function chooseCohort(id: string) {
    setCohort(id);
    setPicked(fresh(id));
    setSends({});
    setHalted(null);
  }

  function toggle(ids: string[], on: boolean) {
    setPicked((now) => {
      const next = new Set(now);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function run() {
    const queue = chosen;
    dialog.current?.close();
    stop.current = false;
    setStopping(false);
    setHalted(null);
    setRunning(true);
    const mark = (id: string, send: Send) => setSends((s) => ({ ...s, [id]: send }));
    setSends((s) => ({ ...s, ...Object.fromEntries(queue.map((p) => [p.id, { state: "waiting" } as Send])) }));

    let i = 0;
    for (; i < queue.length && !stop.current; i++) {
      const p = queue[i];
      mark(p.id, { state: "sending" });
      try {
        const r = await inviteInBulk(p.id, p.invited);
        mark(p.id, r.ok ? { state: "sent" } : { state: r.skipped ? "skipped" : "failed", note: r.error });
        if (r.stop) {
          setHalted(r.error ?? null);
          i++;
          break;
        }
      } catch {
        // The answer never came back, so the email may or may not have gone.
        mark(p.id, { state: "failed", note: "Lost the connection. Reload the page to see if theirs went out." });
        setHalted("The connection dropped partway through. Reload the page before sending the rest.");
        i++;
        break;
      }
    }
    // Anyone the run didn't reach goes back to simply being selected.
    const unreached = new Set(queue.slice(i).map((p) => p.id));
    setSends((s) => Object.fromEntries(Object.entries(s).filter(([id]) => !unreached.has(id))));
    setRunning(false);
    setStopping(false);
    await finishBulkInvite().catch(() => {});
  }

  if (people.length === 0) {
    return (
      <div className="card empty">
        <h3>Everyone&rsquo;s in</h3>
        <p>No one on the roster is waiting for an invite. Add the next cohort&rsquo;s members and they&rsquo;ll show up here.</p>
        <Link href="/members/new" className="btn btn-primary" style={{ marginTop: 20 }}>
          Add a member
        </Link>
      </div>
    );
  }

  const group = (title: string, hint: string, list: Invitee[]) => {
    const left = list.filter((p) => !done(p));
    const on = left.filter((p) => picked.has(p.id)).length;
    return (
      <section className="card invite-group">
        <label className="invite-head">
          <input
            type="checkbox"
            checked={left.length > 0 && on === left.length}
            ref={(el) => {
              if (el) el.indeterminate = on > 0 && on < left.length;
            }}
            disabled={running || left.length === 0}
            onChange={(e) => toggle(left.map((p) => p.id), e.target.checked)}
          />
          <span>
            <strong>{title}</strong>
            <span className="muted small">{hint}</span>
          </span>
          <span className="num muted small">{left.length === 0 ? "Done" : running ? `${left.length} to go` : `${on} of ${left.length} selected`}</span>
        </label>
        <ul className="invite-rows">
          {list.map((p) => (
            <li key={p.id}>
              <label className="invite-row">
                <input
                  type="checkbox"
                  checked={picked.has(p.id) && !done(p)}
                  disabled={running || done(p)}
                  onChange={(e) => toggle([p.id], e.target.checked)}
                />
                <span className="who">
                  <Avatar name={p.name} url={p.avatar_url} />
                  <span style={{ minWidth: 0 }}>
                    <span className="who-name">{p.name}</span>
                    <span className="who-sub">{p.email}</span>
                  </span>
                </span>
                <span className="invite-cohort muted small">
                  {p.cohortNumbers.length ? `Cohort ${p.cohortNumbers.join(", ")}` : ""}
                </span>
                <RowState p={p} send={sends[p.id]} />
              </label>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  return (
    <>
      {options.length > 1 && (
        <div className="invite-pick">
          <label className="label" htmlFor="invite-cohort">
            Who to invite
          </label>
          <select
            id="invite-cohort"
            className="select"
            value={cohort}
            disabled={running}
            onChange={(e) => chooseCohort(e.target.value)}
          >
            <option value="">Everyone</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} · {c.detail}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="stack">
        {newOnes.length > 0 && group("Not invited yet", "Check this box to select or clear everyone.", newOnes)}
        {again.length > 0 && group("Invited, not signed in yet", "Select anyone who needs a fresh invite.", again)}
      </div>

      <div className="invite-bar">
        <div aria-live="polite">
          {running ? (
            <>
              <strong>
                Sending {Math.min(sent + failed + skipped + 1, total)} of {total}
              </strong>
              <span className="muted small">Keep this page open until it finishes.</span>
              <span className="invite-progress" aria-hidden="true">
                <i style={{ width: `${total ? ((sent + failed + skipped) / total) * 100 : 0}%` }} />
              </span>
            </>
          ) : total > 0 ? (
            <>
              <strong>
                {[
                  sent && `${count(sent, "invite")} sent`,
                  failed && `${failed} didn’t send`,
                  skipped && `${skipped} skipped`,
                ]
                  .filter(Boolean)
                  .join(", ") || "Nothing sent"}
              </strong>
              <span className="muted small">
                {halted ??
                  (failed
                    ? "The reason is next to each name. They’re still selected, so you can try again."
                    : chosen.length
                      ? `${count(chosen.length, "person", "people")} still selected and not sent.`
                      : "You’ll see each person as Joined on the roster once they sign in.")}
              </span>
            </>
          ) : (
            <>
              <strong>{chosen.length ? `${count(chosen.length, "person", "people")} selected` : "No one selected"}</strong>
              <span className="muted small">
                The email links to {testflight ? "TestFlight" : "the App Store"}.{" "}
                <Link href="/settings/invites">Change</Link>
              </span>
            </>
          )}
        </div>
        {running ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={stopping}
            onClick={() => {
              stop.current = true;
              setStopping(true);
            }}
          >
            {stopping ? "Stopping…" : "Stop"}
          </button>
        ) : (
          (chosen.length > 0 || total === 0) && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={chosen.length === 0}
              onClick={() => dialog.current?.showModal()}
            >
              {chosen.length ? `Send ${count(chosen.length, "invite")}` : "Send invites"}
            </button>
          )
        )}
      </div>

      <dialog ref={dialog} className="confirm" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="confirm-body">
          <h2>Invite {chosen.length === 1 ? chosen[0].name : `${chosen.length} people`}?</h2>
          <p>
            {chosen.length === 1 ? "Their email goes" : "The emails go"} out right away and can&rsquo;t be taken back.
          </p>
          {appearing > 0 && (
            <p>
              {appearing === chosen.length
                ? `${appearing === 1 ? "They aren’t" : "None of them are"} in the directory yet. Inviting adds them.`
                : appearing === 1
                  ? "One of them isn’t in the directory yet and will appear there."
                  : `${appearing} of them aren’t in the directory yet and will appear there.`}
            </p>
          )}
          {repeats > 0 && (
            <p>
              {chosen.length === 1
                ? "They already have an invite. The new code replaces the old one."
                : repeats === 1
                  ? "One already has an invite. The new code replaces their old one."
                  : `${repeats} already have an invite. The new codes replace their old ones.`}
            </p>
          )}
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={run}>
            Send {count(chosen.length, "invite")}
          </button>
        </div>
      </dialog>
    </>
  );
}

function RowState({ p, send }: { p: Invitee; send?: Send }) {
  if (send?.state === "sent") return <span className="invite-state status status-joined">Sent</span>;
  if (send?.state === "sending") return <span className="invite-state status status-invited is-sending">Sending…</span>;
  if (send?.state === "waiting") return <span className="invite-state muted small">Waiting</span>;
  if (send) return <span className={`invite-state small invite-${send.state}`}>{send.note}</span>;
  if (p.invited) return <span className="invite-state muted small">{p.invitedOn ? `Invited ${p.invitedOn}` : "Invited"}</span>;
  return <span className="invite-state muted small">{p.hidden ? "Joins the directory when invited" : ""}</span>;
}
