import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getCohorts, getRoster } from "@/lib/data";
import { getInstall } from "@/lib/invites";
import { formatDate } from "@/lib/format";
import { BulkInvite, type Invitee } from "./bulk-invite";

export const metadata: Metadata = { title: "Invite members" };

export default async function InvitePage({ searchParams }: PageProps<"/members/invite">) {
  const admin = await requireAdmin();
  const { cohort } = await searchParams;
  const [roster, cohorts, install] = await Promise.all([getRoster(admin), getCohorts(admin), getInstall(admin.db)]);

  const people: Invitee[] = roster
    .filter((r) => r.access === "not-invited" || r.access === "invited")
    .map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      avatar_url: r.avatar_url || null,
      cohortIds: r.cohortIds,
      cohortNumbers: r.cohorts.map((c) => c.number),
      invited: r.access === "invited",
      invitedOn: r.access === "invited" && r.invitedAt ? formatDate(r.invitedAt) : null,
      hidden: !r.is_active,
    }));

  return (
    <>
      <Link href="/members" className="back">
        ← Members
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">Members</p>
          <h1>Invite members</h1>
          <p className="lede">
            Send everyone their invite at once, or one cohort at a time. Each person gets their own email with a link to
            the app and a sign-in code. Uncheck anyone who should wait.
          </p>
        </div>
      </header>
      <BulkInvite
        people={people}
        cohorts={cohorts.map((c) => ({ id: c.id, label: `Cohort ${c.number}`, detail: c.city ?? c.name }))}
        initialCohort={typeof cohort === "string" ? cohort : ""}
        testflight={install.testflight}
      />
    </>
  );
}
