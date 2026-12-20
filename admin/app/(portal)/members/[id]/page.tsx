import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getCohorts, getMember, getPickLists } from "@/lib/data";
import { PhotoEditor } from "./photo-editor";
import { ACCESS_LABEL, ROLE_LABEL } from "@/lib/types";
import { formatDate, timeAgo } from "@/lib/format";
import { MemberForm } from "../member-form";
import { updateMember } from "../actions";
import { MemberActions } from "./member-actions";
import { ExtraEmails, type ExtraEmail } from "./extra-emails";
import { ActivityPanel } from "./activity-panel";
import { getActivity } from "@/lib/activity";

export const metadata: Metadata = { title: "Member" };

export default async function MemberPage({ params, searchParams }: PageProps<"/members/[id]">) {
  const { id } = await params;
  const { saved } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const admin = await requireAdmin();
  const [member, cohorts, picks, extras] = await Promise.all([
    getMember(admin, id),
    getCohorts(admin),
    getPickLists(admin),
    admin.db.from("member_emails").select("id, email, confirmed_at").eq("member_profile_id", id).order("created_at"),
  ]);
  if (!member) notFound();
  const showActivity = member.access === "invited" || member.access === "joined";
  const activity = showActivity ? (await getActivity(admin, [member], 28, member.id))[0] : null;

  const accessNote = {
    "not-invited": member.is_active ? "Nothing sent yet" : "Hidden from the app until you invite them",
    invited: `Invite sent ${timeAgo(member.invitedAt)}`,
    joined: member.last_active_at ? `Last active ${timeAgo(member.last_active_at)}` : "No app activity recorded yet",
    deactivated: "Hidden from the directory and can't sign in",
  }[member.access];

  return (
    <>
      <Link href="/members" className="back">
        ← Members
      </Link>
      <header className="page-head">
        <PhotoEditor id={member.id} name={member.name} url={member.avatar_url}>
          <div>
            <h1>{member.name}</h1>
            <div className="who" style={{ gap: 10, marginTop: 8, flexWrap: "wrap" }}>
              <span className={`badge badge-${member.role}`}>{ROLE_LABEL[member.role]}</span>
              <span className={`status status-${member.access}`}>{ACCESS_LABEL[member.access]}</span>
              <span className="muted small">{accessNote}</span>
            </div>
          </div>
        </PhotoEditor>
        <MemberActions
          id={member.id}
          name={member.name}
          email={member.email}
          access={member.access}
          isActive={member.is_active}
          isSelf={member.id === admin.profileId}
        />
      </header>

      {member.access === "joined" && !member.onboarding_completed_at && (
        <div className="notice notice-info" style={{ marginBottom: 20 }}>
          They&rsquo;ve signed in but haven&rsquo;t finished confirming their profile in the app.
        </div>
      )}

      {activity && <ActivityPanel a={activity} firstName={member.name.split(" ")[0]} />}

      <MemberForm
        key={member.id}
        action={updateMember.bind(null, member.id)}
        initial={member}
        cohorts={cohorts}
        challenges={picks.challenges}
        goals={picks.goals}
        submitLabel="Save changes"
        savedNotice={saved ? "Added to the roster." : undefined}
      />

      {!extras.error && <ExtraEmails memberId={member.id} emails={(extras.data ?? []) as ExtraEmail[]} />}

      {member.onboarding_completed_at && (
        <p className="muted small" style={{ marginTop: 16 }}>
          Confirmed their profile on {formatDate(member.onboarding_completed_at)}.
        </p>
      )}
    </>
  );
}
