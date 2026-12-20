import { formatDate, plural } from "@/lib/format";

/** Shade for a week by days visited: none, 1, 2 to 3, 4 or more. */
function level(days: number) {
  if (days <= 0) return 0;
  if (days === 1) return 1;
  if (days <= 3) return 2;
  return 3;
}

/** One small square per week, oldest on the left. The last is this week so far. */
export function WeekStrip({ weeks, size }: { weeks: { weekOf: string; days: number }[]; size?: "lg" }) {
  const active = weeks.filter((w) => w.days > 0).length;
  return (
    <span
      className={`weeks${size === "lg" ? " weeks-lg" : ""}`}
      role="img"
      aria-label={`Active in ${active} of the last ${weeks.length} weeks`}
    >
      {weeks.map((w, i) => (
        <i
          key={w.weekOf}
          data-level={level(w.days)}
          className={i === weeks.length - 1 ? "is-now" : undefined}
          title={`Week of ${formatDate(w.weekOf, { year: undefined })}: ${w.days ? plural(w.days, "day") : "no visits"}`}
        />
      ))}
    </span>
  );
}
