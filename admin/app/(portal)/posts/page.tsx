import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getAnnouncements, getPosts } from "@/lib/data";
import { Avatar } from "@/components/avatar";
import { ConfirmButton } from "@/components/confirm-button";
import { formatWhen, plural, spaceOnly, timeAgo } from "@/lib/format";
import { SectionHeader } from "@/components/section-header";
import { PageTabs } from "@/components/page-tabs";
import { Reactions } from "@/components/reactions";
import { AnnouncementGroup } from "./announcement-list";
import { deletePost, deleteReply } from "./actions";
import { ReplyForm } from "./reply-form";

export const metadata: Metadata = { title: "Posts" };

const VIEWS = ["all", "scheduled", "drafts", "sent"] as const;
type View = (typeof VIEWS)[number];

const LEDE: Record<View, string> = {
  all: "Everything posted in the app, cohort and Council spaces included. Reply as yourself, or remove anything that doesn’t belong.",
  scheduled: "Posts you’ve written here that go out on their own at the time you picked.",
  drafts: "Posts you’ve started here and haven’t sent.",
  sent: "Posts you’ve sent from here. Each one is in the feed now, under Everything.",
};

const DONE: Record<string, string> = {
  sent: "Sent. It’s in the feed, and notifications are on their way.",
  scheduled: "Scheduled. It goes out on its own at the time you picked.",
};

export default async function PostsPage({ searchParams }: PageProps<"/posts">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const view: View = (VIEWS as readonly string[]).includes(String(params.view)) ? (params.view as View) : "all";
  const done = typeof params.done === "string" ? DONE[params.done] : undefined;
  const [posts, composed] = await Promise.all([view === "all" ? getPosts(admin) : Promise.resolve([]), getAnnouncements(admin)]);

  // null until the push database change (0005) is applied; writing posts waits for it.
  const rows = composed ?? [];
  const scheduled = rows.filter((r) => r.status === "scheduled").sort((a, b) => (a.send_at ?? "").localeCompare(b.send_at ?? ""));
  const drafts = rows.filter((r) => r.status === "draft");
  const sent = rows.filter((r) => r.status === "sent").sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));

  const tab = (key: View, label: string, count?: number) => ({ key, label, count, href: key === "all" ? "/posts" : `/posts?view=${key}` });

  return (
    <>
      <SectionHeader
        eyebrow="Posts"
        title="What’s being said"
        lede={LEDE[view]}
        actions={
          composed !== null && (
            <Link href="/posts/new" className="btn btn-primary">
              New post
            </Link>
          )
        }
      />
      <PageTabs
        label="Posts"
        current={view}
        tabs={[tab("all", "Everything"), tab("scheduled", "Scheduled", scheduled.length), tab("drafts", "Drafts", drafts.length), tab("sent", "Sent from here")]}
      />

      {done && (
        <p className="notice notice-ok" role="status" style={{ marginBottom: 20 }}>
          {done}
        </p>
      )}

      {view === "scheduled" && (
        <Composed rows={scheduled} when={(r) => `Goes out ${formatWhen(r.send_at)}`} empty="Nothing scheduled. Write a post and pick a time, and it waits here until then." ready={composed !== null} />
      )}
      {view === "drafts" && (
        <Composed rows={drafts} when={(r) => `Edited ${timeAgo(r.updated_at)}`} empty="No drafts. Anything you start and save for later shows up here." ready={composed !== null} />
      )}
      {view === "sent" && (
        <Composed rows={sent} when={(r) => `Sent ${formatWhen(r.sent_at)}`} empty="Nothing sent from here yet. Your first post might be the one that tells everyone the app is live." ready={composed !== null} />
      )}

      {view === "all" && (posts.length === 0 ? (
        <div className="card empty">
          <h3>No posts yet</h3>
          <p>When members post in the feed or their cohort space, it&rsquo;ll show up here.</p>
        </div>
      ) : (
        <div className="card rows">
          {posts.map((post) => {
            const author = post.author?.name ?? "A former member";
            return (
              <article key={post.id} className="post">
                <div className="post-head">
                  <div className="who">
                    <Avatar name={author} url={post.author?.avatar_url} />
                    <div style={{ minWidth: 0 }}>
                      {post.author ? (
                        <Link href={`/members/${post.author.id}`} className="who-name">
                          {author}
                        </Link>
                      ) : (
                        <span className="who-name">{author}</span>
                      )}
                      <span className="who-sub">{timeAgo(post.created_at)}</span>
                    </div>
                  </div>
                  <div className="form-actions" style={{ flexWrap: "nowrap" }}>
                    <span className={`scope${post.cohort ? " scope-cohort" : ""}`}>
                      {post.cohort ? spaceOnly(post.cohort) : post.type === "announcement" ? "Announcement" : "Main feed"}
                    </span>
                    <ConfirmButton
                      title="Remove this post?"
                      body={`“${post.title}” and its ${plural(post.replies.length, "reply", "replies")} will be removed for everyone. This can't be undone.`}
                      confirmLabel="Remove post"
                      action={deletePost.bind(null, post.id)}
                    >
                      Remove
                    </ConfirmButton>
                  </div>
                </div>
                <h2 className="post-title">{post.title}</h2>
                <p className="post-body">{post.body}</p>
                <Reactions rows={post.reactions} />
                {post.replies.length > 0 && (
                  <div className="replies">
                    {post.replies.map((r) => (
                      <div key={r.id} className="reply">
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ fontFamily: "var(--font-display)", fontSize: 14 }}>
                            {r.author?.name ?? "A former member"}
                          </strong>{" "}
                          <span className="muted small">{timeAgo(r.created_at)}</span>
                          <p>{r.body}</p>
                          <Reactions rows={r.reactions} />
                        </div>
                        <ConfirmButton
                          className="btn btn-quiet btn-sm"
                          title="Remove this reply?"
                          body="It will be removed for everyone. This can't be undone."
                          confirmLabel="Remove reply"
                          action={deleteReply.bind(null, r.id)}
                        >
                          Remove
                        </ConfirmButton>
                      </div>
                    ))}
                  </div>
                )}
                <ReplyForm postId={post.id} firstName={admin.name.split(" ")[0] || "you"} />
              </article>
            );
          })}
        </div>
      ))}
    </>
  );
}

type Row = NonNullable<Awaited<ReturnType<typeof getAnnouncements>>>[number];

function Composed({ rows, when, empty, ready }: { rows: Row[]; when: (r: Row) => string; empty: string; ready: boolean }) {
  if (!ready) {
    return (
      <div className="card empty">
        <h3>Almost ready</h3>
        <p>Writing posts here opens up once the database change for push notifications is applied.</p>
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="card empty">
        <h3>Nothing here</h3>
        <p>{empty}</p>
      </div>
    );
  }
  return <AnnouncementGroup rows={rows} when={when} />;
}
