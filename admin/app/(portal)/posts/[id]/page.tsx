import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getAnnouncement, getAudienceReach, getCohorts, getCouncilId } from "@/lib/data";
import { formatWhen, isoToEasternInput, spaceOnly } from "@/lib/format";
import { ConfirmButton } from "@/components/confirm-button";
import { AnnouncementForm } from "../announcement-form";
import { deleteAnnouncement, saveAnnouncement, unscheduleAnnouncement } from "../compose-actions";

export const metadata: Metadata = { title: "Post" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function AnnouncementPage({ params, searchParams }: PageProps<"/posts/[id]">) {
  const admin = await requireAdmin();
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();

  const [a, cohorts, reach, councilId, me] = await Promise.all([
    getAnnouncement(admin, id),
    getCohorts(admin),
    getAudienceReach(admin),
    getCouncilId(admin),
    admin.db.from("member_profiles").select("avatar_url").eq("id", admin.profileId).maybeSingle(),
  ]);
  if (!a) notFound();

  const audience = a.cohort ? spaceOnly(a.cohort) : "Everyone";

  if (a.status === "sent") {
    return (
      <>
        <Link href="/posts?view=sent" className="back">
          ← Sent from here
        </Link>
        <header className="page-head">
          <div>
            <p className="eyebrow">Sent {formatWhen(a.sent_at)} · {audience}</p>
            <h1>{a.title}</h1>
          </div>
        </header>
        <div className="card card-pad">
          <p className="post-body" style={{ color: "var(--navy)", fontSize: 17 }}>
            {a.body}
          </p>
          <p className="hint" style={{ marginTop: 20 }}>
            {a.post_id ? (
              <>
                It&rsquo;s a post now. Remove it from <Link href="/posts">Everything</Link> if you need to.
              </>
            ) : (
              "The post this created has since been removed."
            )}
          </p>
        </div>
      </>
    );
  }

  const isScheduled = a.status === "scheduled";
  return (
    <>
      <Link href={isScheduled ? "/posts?view=scheduled" : "/posts?view=drafts"} className="back">
        ← {isScheduled ? "Scheduled" : "Drafts"}
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">{isScheduled ? `Scheduled · ${formatWhen(a.send_at)}` : "Draft"}</p>
          <h1>{a.title}</h1>
        </div>
        <div className="form-actions" style={{ justifyContent: "flex-end" }}>
          {isScheduled && (
            <ConfirmButton
              className="btn btn-secondary btn-sm"
              title="Stop this from going out?"
              body="It goes back to your drafts, unsent. You can schedule or send it again any time."
              confirmLabel="Move to drafts"
              action={unscheduleAnnouncement.bind(null, a.id)}
            >
              Unschedule
            </ConfirmButton>
          )}
          <ConfirmButton
            title="Delete this draft?"
            body={isScheduled ? "It won't go out, and it's gone for good." : "The draft is gone for good."}
            confirmLabel="Delete"
            action={deleteAnnouncement.bind(null, a.id)}
          >
            Delete
          </ConfirmButton>
        </div>
      </header>
      <AnnouncementForm
        action={saveAnnouncement.bind(null, a.id)}
        initial={{
          title: a.title,
          body: a.body,
          cohort_id: a.cohort_id,
          post_type: a.post_type,
          send_at: isoToEasternInput(a.send_at),
          scheduled: isScheduled || Boolean(a.send_at),
        }}
        cohorts={cohorts}
        councilId={councilId}
        reach={reach}
        author={{ name: admin.name, avatarUrl: (me.data?.avatar_url as string) || null }}
        savedNotice={query.saved ? "Draft saved." : undefined}
      />
    </>
  );
}
