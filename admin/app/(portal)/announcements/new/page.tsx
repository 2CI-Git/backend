import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getAnnouncements, getAudienceReach, getCohorts } from "@/lib/data";
import { AnnouncementForm } from "../announcement-form";
import { saveAnnouncement } from "../actions";

export const metadata: Metadata = { title: "New announcement" };

export default async function NewAnnouncementPage() {
  const admin = await requireAdmin();
  const [existing, cohorts, reach, me] = await Promise.all([
    getAnnouncements(admin),
    getCohorts(admin),
    getAudienceReach(admin),
    admin.db.from("member_profiles").select("avatar_url").eq("id", admin.profileId).maybeSingle(),
  ]);
  if (existing === null) redirect("/announcements");

  return (
    <>
      <Link href="/announcements" className="back">
        ← Announcements
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">Announcements</p>
          <h1>New announcement</h1>
        </div>
      </header>
      <AnnouncementForm
        action={saveAnnouncement.bind(null, null)}
        initial={{ title: "", body: "", cohort_id: null, send_at: "", scheduled: false }}
        cohorts={cohorts}
        reach={reach}
        author={{ name: admin.name, avatarUrl: (me.data?.avatar_url as string) || null }}
      />
    </>
  );
}
