"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";

export type JumpPerson = { id: string; name: string; avatar_url: string | null; sub: string; search: string };

type Result = { key: string; href: string; label: string; sub: string; person?: JumpPerson };

/** Places and actions that are one keystroke away, besides people. */
const PLACES: Result[] = [
  { key: "p-home", href: "/", label: "Home", sub: "Since you were last here" },
  { key: "p-new-post", href: "/posts/new", label: "New post", sub: "Posts" },
  { key: "p-new-event", href: "/events/new", label: "New event", sub: "Events" },
  { key: "p-poll", href: "/events/polls/new", label: "Find a time", sub: "Events" },
  { key: "p-add", href: "/members/new", label: "Add a member", sub: "Members" },
  { key: "p-activity", href: "/members/activity", label: "Activity", sub: "Members" },
  { key: "p-feedback", href: "/feedback", label: "Feedback", sub: "Home" },
  { key: "p-insights", href: "/insights", label: "Insights", sub: "How it’s going" },
  { key: "p-referrals", href: "/insights/referrals", label: "Referrals", sub: "Insights" },
  { key: "p-cohorts", href: "/settings/cohorts", label: "Cohorts", sub: "Settings" },
  { key: "p-labels", href: "/settings/labels", label: "Challenges & goals", sub: "Settings" },
  { key: "p-invites", href: "/settings/invites", label: "Invite link", sub: "Settings" },
  { key: "p-sample", href: "/settings/sample", label: "Sample network", sub: "Settings" },
];

const noop = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function rank(text: string, q: string) {
  const t = fold(text);
  if (t.startsWith(q)) return 0;
  if (t.split(/[\s,·]+/).some((w) => w.startsWith(q))) return 1;
  if (t.includes(q)) return 2;
  return -1;
}

/**
 * Jump to anyone or anywhere: press / or ⌘K (Ctrl+K), type a few letters,
 * press Return. With 30-odd people, finding someone is the most common thing
 * done in the portal, so it should never take more than a few keystrokes.
 */
export function JumpTo({ people }: { people: JumpPerson[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const mac = useSyncExternalStore(noop, isMac, () => true);

  const open = () => {
    setQ("");
    setAt(0);
    dialog.current?.showModal();
    input.current?.focus();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else open();
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo<Result[]>(() => {
    const query = fold(q.trim());
    const asResult = (p: JumpPerson): Result => ({ key: p.id, href: `/members/${p.id}`, label: p.name, sub: p.sub, person: p });
    if (!query) return people.slice(0, 6).map(asResult).concat(PLACES.slice(0, 4));
    const scored = [
      ...people.map((p) => ({ r: asResult(p), s: Math.min(...[rank(p.name, query), rank(p.search, query) === -1 ? -1 : rank(p.search, query) + 3].filter((n) => n >= 0).concat(99)) })),
      ...PLACES.map((r) => ({ r, s: rank(r.label, query) === -1 ? 99 : rank(r.label, query) + 1 })),
    ].filter((x) => x.s < 99);
    return scored.sort((a, b) => a.s - b.s || a.r.label.localeCompare(b.r.label)).slice(0, 8).map((x) => x.r);
  }, [q, people]);

  const go = (r: Result | undefined) => {
    if (!r) return;
    dialog.current?.close();
    router.push(r.href);
  };

  return (
    <>
      <button type="button" className="jump-button" onClick={open} aria-keyshortcuts="Meta+K Control+K /">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
        <span className="jump-label">Jump to…</span>
        <kbd>{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>

      <dialog ref={dialog} className="jump" aria-label="Jump to" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="jump-field">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(results[at]);
              }
            }}
            placeholder="A member, a company, a city, or a page"
            aria-label="Search"
            aria-controls="jump-results"
            aria-activedescendant={results[at] ? `jump-${results[at].key}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <kbd>esc</kbd>
        </div>
        {results.length === 0 ? (
          <p className="jump-empty">Nobody and nothing called “{q.trim()}”.</p>
        ) : (
          <ul id="jump-results" role="listbox" className="jump-results">
            {!q.trim() && <li className="jump-group" role="presentation">Members</li>}
            {results.map((r, i) => (
              <Fragment key={r.key}>
                {!q.trim() && i === results.findIndex((x) => !x.person) && (
                  <li className="jump-group" role="presentation">
                    Go to
                  </li>
                )}
                <li role="presentation">
                <a
                  id={`jump-${r.key}`}
                  role="option"
                  aria-selected={i === at}
                  href={r.href}
                  onMouseMove={() => setAt(i)}
                  onClick={(e) => {
                    e.preventDefault();
                    go(r);
                  }}
                >
                  {r.person ? (
                    <Avatar name={r.person.name} url={r.person.avatar_url} />
                  ) : (
                    <span className="jump-page" aria-hidden="true">→</span>
                  )}
                  <span className="jump-text">
                    <strong>{r.label}</strong>
                    <span>{r.sub}</span>
                  </span>
                </a>
                </li>
              </Fragment>
            ))}
          </ul>
        )}
      </dialog>
    </>
  );
}
