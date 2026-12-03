import Link from "next/link";
import type { AnnouncementRow } from "@/lib/data";

export function AnnouncementGroup({ title, rows, when }: { title: string; rows: AnnouncementRow[]; when: (r: AnnouncementRow) => string }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h2 className="group-title">
        {title} <span className="count">{rows.length}</span>
      </h2>
      <div className="card rows">
        {rows.map((r) => (
          <Link key={r.id} href={`/announcements/${r.id}`} className="row announcement-row">
            <div style={{ minWidth: 0 }}>
              <span className="announcement-title">{r.title}</span>
              <span className="announcement-body">{r.body}</span>
            </div>
            <div className="announcement-meta">
              <span className={`scope${r.cohort ? " scope-cohort" : ""}`}>
                {r.cohort ? `Cohort ${r.cohort.number} only` : "Everyone"}
              </span>
              <span className="muted small">{when(r)}</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
