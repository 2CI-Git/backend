import Link from "next/link";
import type { AnnouncementRow } from "@/lib/data";
import { POST_TYPE_LABEL } from "@/lib/types";
import { spaceOnly } from "@/lib/format";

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
              {r.post_type !== "announcement" && <span className="scope">{POST_TYPE_LABEL[r.post_type]}</span>}
              <span className={`scope${r.cohort ? " scope-cohort" : ""}`}>
                {r.cohort ? spaceOnly(r.cohort) : "Everyone"}
              </span>
              <span className="muted small">{when(r)}</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
