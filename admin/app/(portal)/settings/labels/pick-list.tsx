"use client";

import { keepFieldsOnSubmit } from "@/components/use-keep-form";

import { useActionState, useTransition } from "react";
import { addPick, movePick, renamePick, setPickActive, type PickState } from "./actions";
import type { PickOption } from "@/lib/data";
import { DIRECTORY_THRESHOLD } from "@/lib/types";
import { plural } from "@/lib/format";

type Kind = "challenge" | "goal";

function RenameForm({ kind, item }: { kind: Kind; item: PickOption }) {
  const [state, action, pending] = useActionState<PickState, FormData>(renamePick.bind(null, kind, item.id), {});
  return (
    <form onSubmit={keepFieldsOnSubmit(action)} className="form-actions" style={{ flexWrap: "nowrap" }}>
      <label className="sr-only" htmlFor={`rename-${item.id}`}>
        Name
      </label>
      <input id={`rename-${item.id}`} name="name" className="input" defaultValue={item.name} style={{ minHeight: 38 }} />
      <button className="btn btn-secondary btn-sm" disabled={pending}>
        Save
      </button>
      {state.error && <span className="notice notice-error small">{state.error}</span>}
    </form>
  );
}

function Row({ kind, item, first, last }: { kind: Kind; item: PickOption; first: boolean; last: boolean }) {
  const [pending, start] = useTransition();
  const pct = Math.min(100, (item.count / DIRECTORY_THRESHOLD) * 100);
  const showsInDirectory = kind === "challenge" && item.count >= DIRECTORY_THRESHOLD;

  return (
    <details className="edit" style={{ opacity: item.is_active ? 1 : 0.6 }}>
      <summary className="row label-row" style={{ cursor: "pointer" }}>
        <span style={{ minWidth: 0 }}>
          <span className="row-title">{item.name}</span>
          {!item.is_active && <span className="muted small"> · Retired</span>}
        </span>
        <span className="meter" title={kind === "challenge" ? `Shows in the directory at ${DIRECTORY_THRESHOLD}` : undefined}>
          {kind === "challenge" && (
            <span className="meter-bar" aria-hidden="true">
              <i className={showsInDirectory ? "full" : ""} style={{ width: `${pct}%` }} />
            </span>
          )}
          {plural(item.count, "member")}
          {kind === "challenge" && (showsInDirectory ? " · in directory" : "")}
        </span>
        <span className="btn btn-quiet btn-sm">
          <span className="when-closed">Edit</span>
          <span className="when-open">Close</span>
        </span>
      </summary>
      <div className="edit-panel" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
        <RenameForm kind={kind} item={item} />
        <div className="form-actions">
          <button className="btn btn-quiet btn-sm" disabled={first || pending} onClick={() => start(() => movePick(kind, item.id, -1))} aria-label="Move up">
            ↑ Up
          </button>
          <button className="btn btn-quiet btn-sm" disabled={last || pending} onClick={() => start(() => movePick(kind, item.id, 1))} aria-label="Move down">
            ↓ Down
          </button>
          <button
            className={item.is_active ? "btn btn-danger btn-sm" : "btn btn-secondary btn-sm"}
            disabled={pending}
            onClick={() => start(() => setPickActive(kind, item.id, !item.is_active))}
          >
            {item.is_active ? "Retire" : "Bring back"}
          </button>
        </div>
      </div>
    </details>
  );
}

export function PickList({ kind, items }: { kind: Kind; items: PickOption[] }) {
  const [state, action, pending] = useActionState<PickState, FormData>(addPick.bind(null, kind), {});
  return (
    <div className="card">
      <div className="rows">
        {items.map((item, i) => (
          <Row key={item.id} kind={kind} item={item} first={i === 0} last={i === items.length - 1} />
        ))}
      </div>
      <form onSubmit={keepFieldsOnSubmit(action)} key={state.ok} className="toolbar" style={{ borderTop: "1px solid var(--navy-12)", borderBottom: 0 }}>
        <label className="sr-only" htmlFor={`add-${kind}`}>
          New {kind}
        </label>
        <input id={`add-${kind}`} name="name" className="input" placeholder={kind === "challenge" ? "Add a challenge" : "Add a goal"} />
        <button className="btn btn-secondary btn-sm" disabled={pending}>
          Add
        </button>
        {state.error && <span className="notice notice-error small">{state.error}</span>}
      </form>
    </div>
  );
}
