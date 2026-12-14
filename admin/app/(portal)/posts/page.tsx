import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getPosts } from "@/lib/data";
import { Avatar } from "@/components/avatar";
import { ConfirmButton } from "@/components/confirm-button";
import { plural, spaceOnly, timeAgo } from "@/lib/format";
import { deletePost, deleteReply } from "./actions";
import { ReplyForm } from "./reply-form";

export const metadata: Metadata = { title: "Posts" };

export default async function PostsPage() {
  const admin = await requireAdmin();
  const posts = await getPosts(admin);

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Posts</p>
          <h1>Feed, cohort, and Council posts</h1>
          <p className="lede">
            Everything members have posted, newest first, including private cohort and Council posts. Remove anything that
            doesn&rsquo;t belong.
          </p>
        </div>
      </header>

      {posts.length === 0 ? (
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
      )}
    </>
  );
}
