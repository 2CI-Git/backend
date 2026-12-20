import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getCohorts, getRoster } from "@/lib/data";
import { COHORT_STATUS_LABEL } from "@/lib/types";
import { formatRange, plural } from "@/lib/format";
import { CohortForm } from "./cohort-form";
import { SectionHeader } from "@/components/section-header";
import { SETTINGS_TABS } from "@/components/page-tabs";
import { SETTINGS_TITLE } from "../shared";

export const metadata: Metadata = { title: "Cohorts" };

export default async function CohortsPage() {
  const admin = await requireAdmin();
  const [cohorts, roster] = await Promise.all([getCohorts(admin), getRoster(admin)]);
  const sizes = new Map<string, number>();
  for (const r of roster) if (r.is_active) for (const id of r.cohortIds) sizes.set(id, (sizes.get(id) ?? 0) + 1);
  const nextNumber = Math.max(0, ...cohorts.map((c) => c.number)) + 1;

  return (
    <>
      <SectionHeader
        eyebrow="Settings"
        title={SETTINGS_TITLE}
        lede="Cohorts go by number, since cities repeat. Add a new one as soon as it’s confirmed, even before the dates are set."
        tabs={SETTINGS_TABS}
        current="cohorts"
      />

      <div className="card rows">
        {cohorts.map((c) => (
          <details key={c.id} className="edit">
            <summary className="row cohort-row" style={{ cursor: "pointer" }}>
              <span className="cohort-num" aria-label={`Cohort ${c.number}`}>
                {c.number}
              </span>
              <span style={{ minWidth: 0 }}>
                <span className="row-title">
                  {c.emoji && <span className="cohort-emoji">{c.emoji}</span>}
                  {c.name}
                </span>
                <span className="row-sub" style={{ display: "block" }}>
                  {formatRange(c.starts_on, c.ends_on)} ·{" "}
                  <Link href={`/members?cohort=${c.id}`} style={{ textUnderlineOffset: 3 }}>
                    {plural(sizes.get(c.id) ?? 0, "member")}
                  </Link>
                </span>
              </span>
              <span className="form-actions">
                <span className={`badge ${c.status === "upcoming" || c.status === "active" ? "badge-admin" : "badge-member"}`}>
                  {COHORT_STATUS_LABEL[c.status]}
                </span>
                <span className="btn btn-quiet btn-sm">
                  <span className="when-closed">Edit</span>
                  <span className="when-open">Close</span>
                </span>
              </span>
            </summary>
            <div className="edit-panel">
              <CohortForm cohort={c} />
            </div>
          </details>
        ))}
      </div>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Add a cohort</h2>
            <p>New cohorts show up in the app straight away. Dates can wait.</p>
          </div>
        </div>
        <div className="card card-pad">
          <CohortForm nextNumber={nextNumber} />
        </div>
      </section>
    </>
  );
}
