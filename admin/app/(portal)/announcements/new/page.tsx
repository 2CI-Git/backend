import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getAnnouncements, getAudienceReach, getCohorts, getCouncilId } from "@/lib/data";
import { AnnouncementForm } from "../announcement-form";
import { saveAnnouncement } from "../actions";

export const metadata: Metadata = { title: "New post" };

export default async function NewAnnouncementPage() {
  const admin = await requireAdmin();
  const [existing, cohorts, reach, councilId, me] = await Promise.all([
    getAnnouncements(admin),
    getCohorts(admin),
    getAudienceReach(admin),
    getCouncilId(admin),
    admin.db.from("member_profiles").select("avatar_url").eq("id", admin.profileId).maybeSingle(),
  ]);
  if (existing === null) redirect("/announcements");

  return (
    <>
      <Link href="/announcements" className="back">
        ← Compose
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">Compose</p>
          <h1>New post</h1>
        </div>
      </header>
      <AnnouncementForm
        action={saveAnnouncement.bind(null, null)}
        initial={{ title: "", body: "", cohort_id: null, post_type: "announcement", send_at: "", scheduled: false }}
        cohorts={cohorts}
        councilId={councilId}
        reach={reach}
        author={{ name: admin.name, avatarUrl: (me.data?.avatar_url as string) || null }}
      />
    </>
  );
}
