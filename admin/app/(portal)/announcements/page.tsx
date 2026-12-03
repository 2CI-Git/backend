import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getAnnouncements } from "@/lib/data";
import { AnnouncementGroup as Group } from "./announcement-list";
import { formatWhen, timeAgo } from "@/lib/format";

export const metadata: Metadata = { title: "Announcements" };

const DONE: Record<string, string> = {
  sent: "Sent. It's in the feed, and notifications are on their way.",
  scheduled: "Scheduled. It goes out on its own at the time you picked.",
};

export default async function AnnouncementsPage({ searchParams }: PageProps<"/announcements">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const done = typeof params.done === "string" ? DONE[params.done] : undefined;
  const rows = await getAnnouncements(admin);

  const scheduled = (rows ?? [])
    .filter((r) => r.status === "scheduled")
    .sort((a, b) => (a.send_at ?? "").localeCompare(b.send_at ?? ""));
  const drafts = (rows ?? []).filter((r) => r.status === "draft");
  const sent = (rows ?? [])
    .filter((r) => r.status === "sent")
    .sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Announcements</p>
          <h1>Say something to the network</h1>
          <p className="lede">
            Write it here, see how it lands, and send it now or later. It posts to the feed (or one cohort&rsquo;s
            space) and notifies members who haven&rsquo;t turned announcements off.
          </p>
        </div>
        {rows !== null && (
          <Link href="/announcements/new" className="btn btn-primary">
            New announcement
          </Link>
        )}
      </header>

      {done && (
        <p className="notice notice-ok" role="status" style={{ marginBottom: 20 }}>
          {done}
        </p>
      )}

      {rows === null ? (
        <div className="card empty">
          <h3>Almost ready</h3>
          <p>Announcements open up once the database change for push notifications is applied.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="card empty">
          <h3>Nothing sent yet</h3>
          <p>Your first announcement might be the one that tells everyone the app is live.</p>
          <Link href="/announcements/new" className="btn btn-primary" style={{ marginTop: 20 }}>
            Write one
          </Link>
        </div>
      ) : (
        <div className="stack">
          <Group title="Scheduled" rows={scheduled} when={(r) => `Goes out ${formatWhen(r.send_at)}`} />
          <Group title="Drafts" rows={drafts} when={(r) => `Edited ${timeAgo(r.updated_at)}`} />
          <Group title="Sent" rows={sent} when={(r) => `Sent ${formatWhen(r.sent_at)}`} />
        </div>
      )}
    </>
  );
}
