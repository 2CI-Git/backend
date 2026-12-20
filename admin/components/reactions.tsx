import type { ReactionRow } from "@/lib/data";

/*
 * Reactions on a post or reply (migration 0024), in the app's order. Hover a
 * pill to see who reacted; the line after the pills names them, as the app does.
 */

const KINDS = [
  { kind: "clap", emoji: "👏", label: "Applause" },
  { kind: "idea", emoji: "💡", label: "Insight" },
  { kind: "raise", emoji: "🙌", label: "Support" },
  { kind: "heart", emoji: "❤️", label: "Love" },
  { kind: "laugh", emoji: "😂", label: "Funny" },
] as const;

function nameList(names: string[]) {
  if (names.length <= 2) return names.join(" and ");
  if (names.length === 3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
  return `${names[0]}, ${names[1]}, and ${names.length - 2} others`;
}

export function Reactions({ rows }: { rows?: ReactionRow[] }) {
  if (!rows || rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const name = (r: ReactionRow) => r.member?.name ?? "A former member";
  const groups = KINDS.map((k) => ({ ...k, names: sorted.filter((r) => r.kind === k.kind).map(name) })).filter(
    (g) => g.names.length > 0,
  );
  const people = [...new Set(sorted.map(name))];

  return (
    <div className="reactions">
      {groups.map((g) => (
        <span key={g.kind} className="reaction-pill" title={`${g.label}: ${g.names.join(", ")}`}>
          <span aria-hidden="true">{g.emoji}</span> {g.names.length}
          <span className="sr-only">
            {" "}
            {g.label} from {g.names.join(", ")}
          </span>
        </span>
      ))}
      <span className="muted small" aria-hidden="true">
        {nameList(people)}
      </span>
    </div>
  );
}
