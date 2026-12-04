"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

/*
 * Calendar and time pickers for the portal. Each keeps a hidden input with
 * the same name and format the old native field sent (YYYY-MM-DD, HH:MM), so
 * the server actions don't change.
 */

type Invalid = { "aria-invalid"?: boolean | true; "aria-describedby"?: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

type Ymd = { y: number; m: number; d: number }; // m is 0-11

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = ({ y, m, d }: Ymd) => `${y}-${pad(m + 1)}-${pad(d)}`;
function parseIso(value: string | undefined | null): Ymd | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  return match ? { y: +match[1], m: +match[2] - 1, d: +match[3] } : null;
}
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const weekday = ({ y, m, d }: Ymd) => new Date(Date.UTC(y, m, d)).getUTCDay();
function addDays(day: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(day.y, day.m, day.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}
function todayYmd(): Ymd {
  const t = new Date();
  return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
}

/** "Tue, Jan 12, 2027" */
export function formatDay(value: string) {
  const day = parseIso(value);
  if (!day) return "";
  return `${WEEKDAYS[weekday(day)]}, ${SHORT_MONTHS[day.m]} ${day.d}, ${day.y}`;
}

/** Closes a popover on outside press or Escape. */
function useDismiss(open: boolean, root: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) close();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, root, close]);
}

const CalendarIcon = () => (
  <svg className="picker-icon" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="M3 8.5h14M7 2.75v3.5M13 2.75v3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

const ClockIcon = () => (
  <svg className="picker-icon" viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="M10 6v4.25l2.75 1.75" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Chevron = ({ dir }: { dir: "left" | "right" }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    <path d={dir === "left" ? "M12 5l-5 5 5 5" : "M8 5l5 5-5 5"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// MARK: - Date

export function DateField({
  id,
  name,
  value: controlled,
  defaultValue = "",
  onChange,
  min,
  openTo,
  placeholder = "Pick a day",
  clearable = false,
  invalid,
}: {
  id: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Days before this (YYYY-MM-DD) can't be picked. */
  min?: string;
  /** The month to open on when nothing is picked yet. */
  openTo?: string;
  placeholder?: string;
  clearable?: boolean;
  invalid?: Invalid;
}) {
  const [own, setOwn] = useState(defaultValue);
  const value = controlled ?? own;
  const set = (v: string) => {
    if (controlled === undefined) setOwn(v);
    onChange?.(v);
  };

  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useMemo(() => () => setOpen(false), []);
  useDismiss(open, root, close);

  return (
    <div className="picker" ref={root}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={trigger}
        id={id}
        type="button"
        className={`input picker-trigger${value ? "" : " is-empty"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        {...invalid}
      >
        <CalendarIcon />
        <span>{value ? formatDay(value) : placeholder}</span>
      </button>
      {open && (
        <Calendar
          value={value}
          min={min}
          openTo={openTo}
          clearable={clearable && !!value}
          onPick={(v) => {
            set(v);
            setOpen(false);
            trigger.current?.focus();
          }}
          onClear={() => {
            set("");
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function Calendar({
  value,
  min,
  openTo,
  clearable,
  onPick,
  onClear,
}: {
  value: string;
  min?: string;
  openTo?: string;
  clearable: boolean;
  onPick: (value: string) => void;
  onClear: () => void;
}) {
  const today = todayYmd();
  const selected = parseIso(value);
  const start = selected ?? parseIso(openTo) ?? parseIso(min) ?? today;
  const [view, setView] = useState({ y: start.y, m: start.m });
  const [focus, setFocus] = useState<Ymd>(start);
  const grid = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const minIso = min ?? "";

  // Keep keyboard focus on the focused day as it moves.
  useEffect(() => {
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${toIso(focus)}"]`)?.focus();
  }, [focus]);

  const move = (to: Ymd) => {
    setFocus(to);
    setView({ y: to.y, m: to.m });
  };
  const shiftMonth = (n: number) => {
    const t = new Date(Date.UTC(view.y, view.m + n, 1));
    const y = t.getUTCFullYear();
    const m = t.getUTCMonth();
    setView({ y, m });
    setFocus({ y, m, d: Math.min(focus.d, daysIn(y, m)) });
  };

  const onKey = (e: KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in step) {
      e.preventDefault();
      move(addDays(focus, step[e.key]));
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      shiftMonth(e.key === "PageUp" ? -1 : 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      move(addDays(focus, -weekday(focus)));
    } else if (e.key === "End") {
      e.preventDefault();
      move(addDays(focus, 6 - weekday(focus)));
    }
  };

  const first = weekday({ y: view.y, m: view.m, d: 1 });
  const count = daysIn(view.y, view.m);
  const cells: (Ymd | null)[] = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: count }, (_, i) => ({ y: view.y, m: view.m, d: i + 1 })),
  ];
  while (cells.length % 7) cells.push(null);

  const todayIso = toIso(today);
  const focusIso = toIso(focus);
  const inView = focus.y === view.y && focus.m === view.m;

  return (
    <div className="picker-pop calendar" role="dialog" aria-labelledby={labelId}>
      <div className="calendar-head">
        <button type="button" className="calendar-nav" onClick={() => shiftMonth(-1)} aria-label="Previous month">
          <Chevron dir="left" />
        </button>
        <p id={labelId} className="calendar-title" aria-live="polite">
          {MONTHS[view.m]} <span>{view.y}</span>
        </p>
        <button type="button" className="calendar-nav" onClick={() => shiftMonth(1)} aria-label="Next month">
          <Chevron dir="right" />
        </button>
      </div>
      <div className="calendar-grid" ref={grid} onKeyDown={onKey} role="grid" aria-labelledby={labelId}>
        {WEEKDAY_LETTERS.map((w, i) => (
          <span key={i} className="calendar-dow" aria-hidden="true">
            {w}
          </span>
        ))}
        {cells.map((cell, i) => {
          if (!cell) return <span key={`x${i}`} aria-hidden="true" />;
          const iso = toIso(cell);
          const disabled = !!minIso && iso < minIso;
          const isSelected = iso === value;
          const tabbable = inView ? iso === focusIso : cell.d === 1;
          return (
            <button
              key={iso}
              type="button"
              data-day={iso}
              className={`calendar-day${isSelected ? " is-selected" : ""}${iso === todayIso ? " is-today" : ""}`}
              disabled={disabled}
              tabIndex={tabbable ? 0 : -1}
              aria-pressed={isSelected}
              aria-label={`${formatDay(iso)}${iso === todayIso ? ", today" : ""}`}
              onClick={() => onPick(iso)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  if (!disabled) onPick(iso);
                }
              }}
            >
              {cell.d}
            </button>
          );
        })}
      </div>
      <div className="calendar-foot">
        <button
          type="button"
          className="calendar-link"
          disabled={!!minIso && todayIso < minIso}
          onClick={() => onPick(todayIso)}
        >
          Today
        </button>
        {clearable && (
          <button type="button" className="calendar-link is-quiet" onClick={onClear}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

// MARK: - Time

/** "18:30" → "6:30 PM" */
export function formatTime(value: string) {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return "";
  const h = +match[1];
  const m = match[2];
  return `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
}

/**
 * Reads what people type: "6", "6p", "6:30 pm", "630p", "18:30", "1830",
 * "noon". Without AM or PM, 1 to 6 means afternoon, since events at 3 AM
 * are rarer than typos.
 */
export function parseTime(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/\./g, "");
  if (!t) return null;
  if (t === "noon") return "12:00";
  if (t === "midnight") return "00:00";
  const match = /^(\d{1,2})(?::?(\d{2}))?\s*(a|am|p|pm)?$/.exec(t);
  if (!match) return null;
  let h = +match[1];
  const m = match[2] ? +match[2] : 0;
  const meridiem = match[3]?.[0];
  if (m > 59) return null;
  if (meridiem) {
    if (h < 1 || h > 12) return null;
    if (meridiem === "p" && h !== 12) h += 12;
    if (meridiem === "a" && h === 12) h = 0;
  } else {
    if (h > 23) return null;
    if (h >= 1 && h <= 6 && !match[1].startsWith("0")) h += 12;
  }
  return `${pad(h)}:${pad(m)}`;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

function duration(from: string, to: string) {
  const diff = minutes(to) - minutes(from);
  if (diff <= 0) return "";
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (!h) return `${m} min`;
  if (!m) return `${h} hr`;
  if (m === 30) return `${h}.5 hr`;
  return `${h} hr ${m} min`;
}

export function TimeField({
  id,
  name,
  value: controlled,
  defaultValue = "",
  onChange,
  after,
  placeholder = "Pick a time",
  invalid,
  className = "",
}: {
  id: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** A start time (HH:MM): only later times are offered, with how long each runs. */
  after?: string;
  placeholder?: string;
  invalid?: Invalid;
  className?: string;
}) {
  const [own, setOwn] = useState(defaultValue);
  const value = controlled ?? own;
  const [text, setText] = useState<string | null>(null); // while typing
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const close = useMemo(() => () => setOpen(false), []);
  useDismiss(open, root, close);

  const options = useMemo(() => {
    const all: string[] = [];
    const from = after && /^\d{2}:\d{2}$/.test(after) ? minutes(after) + 15 : 0;
    for (let t = from; t < 24 * 60; t += 15) all.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
    return all;
  }, [after]);

  const set = (v: string) => {
    if (controlled === undefined) setOwn(v);
    onChange?.(v);
  };

  // Open near the picked time, or mid-morning, or an hour after the start.
  useEffect(() => {
    if (!open || !list.current) return;
    const target = value || (after ? "" : "09:00");
    let index = target ? options.findIndex((o) => o >= target) : 3;
    if (index < 0) index = options.length - 1;
    setActive(value ? index : -1);
    const item = list.current.children[Math.max(0, index - 2)] as HTMLElement | undefined;
    if (item) list.current.scrollTop = item.offsetTop - 4;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || active < 0 || !list.current) return;
    (list.current.children[active] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const commit = (v: string) => {
    set(v);
    setText(null);
    setOpen(false);
  };

  const onBlur = () => {
    if (text === null) return;
    if (!text.trim()) set("");
    else {
      const parsed = parseTime(text);
      if (parsed) set(parsed);
    }
    setText(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(options.length - 1, Math.max(0, a + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && active >= 0) commit(options[active]);
      else {
        onBlur();
        setOpen(false);
      }
    } else if (e.key === "Escape") {
      setText(null);
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  const shown = text ?? (value ? formatTime(value) : "");

  return (
    <div className={`picker ${className}`} ref={root}>
      {name && <input type="hidden" name={name} value={value} />}
      <div className="picker-time">
        <ClockIcon />
        <input
          id={id}
          className="input picker-time-input"
          value={shown}
          placeholder={placeholder}
          autoComplete="off"
          inputMode="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            const parsed = parseTime(e.target.value);
            if (parsed) {
              const i = options.findIndex((o) => o >= parsed);
              setActive(i);
            }
          }}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          {...invalid}
        />
      </div>
      {open && (
        <ul className="picker-pop time-list" id={listId} role="listbox" ref={list} aria-label="Times">
          {options.map((o, i) => (
            <li
              key={o}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o === value}
              className={`time-option${o === value ? " is-selected" : ""}${i === active ? " is-active" : ""}`}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => commit(o)}
              onPointerEnter={() => setActive(i)}
            >
              <span>{formatTime(o)}</span>
              {after && <small>{duration(after, o)}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A day and a time that submit as one "YYYY-MM-DDTHH:MM" value. */
export function DateTimeField({
  id,
  name,
  defaultValue = "",
  min,
  invalid,
}: {
  id: string;
  name: string;
  defaultValue?: string;
  min?: string;
  invalid?: Invalid;
}) {
  const [date, setDate] = useState(defaultValue.slice(0, 10));
  const [time, setTime] = useState(defaultValue.slice(11, 16));
  return (
    <div className="picker-pair">
      <input type="hidden" name={name} value={date && time ? `${date}T${time}` : ""} />
      <DateField id={id} value={date} onChange={setDate} min={min} invalid={invalid} />
      <TimeField id={`${id}-time`} value={time} onChange={setTime} invalid={invalid} />
    </div>
  );
}
