export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}

const tz = "America/New_York";

export function formatDate(value: string | null | undefined, opts?: Intl.DateTimeFormatOptions) {
  if (!value) return "";
  // Plain dates (YYYY-MM-DD) are calendar days, not instants.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : tz,
    ...opts,
  });
}

/** "2–4 Feb 2027", "28 Feb – 2 Mar 2027", or "Dates to come". */
export function formatRange(start: string | null, end: string | null) {
  if (!start) return "Dates to come";
  const s = new Date(`${start}T12:00:00Z`);
  const e = end ? new Date(`${end}T12:00:00Z`) : null;
  const day = (d: Date) => d.getUTCDate();
  const mon = (d: Date) => d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const yr = (d: Date) => d.getUTCFullYear();
  if (!e || e.getTime() === s.getTime()) return `${mon(s)} ${day(s)}, ${yr(s)}`;
  if (mon(s) === mon(e) && yr(s) === yr(e)) return `${mon(s)} ${day(s)}–${day(e)}, ${yr(s)}`;
  if (yr(s) === yr(e)) return `${mon(s)} ${day(s)} – ${mon(e)} ${day(e)}, ${yr(s)}`;
  return `${mon(s)} ${day(s)}, ${yr(s)} – ${mon(e)} ${day(e)}, ${yr(e)}`;
}

export function timeAgo(value: string | null | undefined, now = Date.now()) {
  if (!value) return "";
  const diff = Math.max(0, now - new Date(value).getTime());
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.round(hr / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return formatDate(value, { year: undefined });
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/*
 * Announcement times are typed in Eastern time (where Mark is), whatever
 * zone the server runs in. datetime-local inputs carry no zone, so convert.
 */
const ET = "America/New_York";

function zoneOffsetMs(utcMs: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(utcMs))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - utcMs;
}

/** "2026-12-05T09:00" in Eastern time → ISO instant, or null if malformed. */
export function easternInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let utc = wall - zoneOffsetMs(wall, ET);
  utc = wall - zoneOffsetMs(utc, ET); // settle across a DST change
  return new Date(utc).toISOString();
}

/** ISO instant → "2026-12-05T09:00" in Eastern time, for a datetime-local input. */
export function isoToEasternInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime();
  return new Date(ms + zoneOffsetMs(ms, ET)).toISOString().slice(0, 16);
}

/** "Fri, Dec 5 at 9:00 AM ET" */
export function formatWhen(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: ET });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: ET });
  return `${day} at ${time} ET`;
}
