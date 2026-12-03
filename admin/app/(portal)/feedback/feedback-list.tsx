import Link from "next/link";
import type { FeedbackRow } from "@/lib/data";
import { Avatar } from "@/components/avatar";
import { FEEDBACK_STATUSES, FEEDBACK_STATUS_LABEL } from "@/lib/types";
import { formatDate, timeAgo } from "@/lib/format";
import { setFeedbackStatus } from "./actions";

const SOURCE_LABEL: Record<string, string> = {
  menu: "from the menu",
  shake: "shook to report",
  account_deletion: "asked to delete their account",
};

export type FeedbackView = "open" | "done" | "all";

export function FeedbackList({ rows, view }: { rows: FeedbackRow[]; view: FeedbackView }) {
  if (rows.length === 0) {
    return (
      <div className="empty">
        <h3>{view === "open" ? "You're all caught up" : "Nothing here yet"}</h3>
        <p>
          {view === "open"
            ? "When a member sends feedback from the app, it lands here."
            : "Feedback you mark done will collect here."}
        </p>
      </div>
    );
  }

  return (
    <div className="rows">
      {rows.map((row) => (
        <FeedbackItem key={row.id} row={row} />
      ))}
    </div>
  );
}

function FeedbackItem({ row }: { row: FeedbackRow }) {
  const name = row.member?.name ?? "A former member";
  const first = name.split(/\s+/)[0];
  const phone = row.member?.phone?.phone_number?.trim();
  const context = [
    row.screen && `On ${row.screen}`,
    row.app_version && `2CI ${row.app_version}`,
    [row.device, row.os_version].filter(Boolean).join(", ") || null,
  ].filter(Boolean) as string[];

  return (
    <article className={`post feedback${row.status === "new" ? " is-new" : ""}`}>
      <div className="feedback-head">
        <div className="who">
          <Avatar name={name} url={row.member?.avatar_url} />
          <div style={{ minWidth: 0 }}>
            {row.member ? (
              <Link href={`/members/${row.member.id}`} className="who-name">
                {name}
              </Link>
            ) : (
              <span className="who-name">{name}</span>
            )}
            <span className="who-sub" title={formatDate(row.created_at, { hour: "numeric", minute: "2-digit" })}>
              {timeAgo(row.created_at)} · {SOURCE_LABEL[row.source] ?? "from the menu"}
            </span>
          </div>
        </div>
        <form className="status-switch" aria-label={`Status of ${first}'s feedback`}>
          {FEEDBACK_STATUSES.map((s) => (
            <button
              key={s}
              formAction={setFeedbackStatus.bind(null, row.id, s)}
              aria-pressed={row.status === s}
              className={`status-${s}`}
            >
              {FEEDBACK_STATUS_LABEL[s]}
            </button>
          ))}
        </form>
      </div>

      <p className="feedback-body">{row.body}</p>

      <div className="feedback-foot">
        {context.length > 0 && (
          <ul className="feedback-context" aria-label="Where it was sent from">
            {context.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
        {row.member && (
          <div className="feedback-reply">
            <a className="btn btn-secondary btn-sm" href={`mailto:${row.member.email}?subject=${encodeURIComponent("Your 2CI feedback")}`}>
              Email {first}
            </a>
            {phone && (
              <a className="btn btn-quiet btn-sm" href={`sms:${phone.replace(/[^\d+]/g, "")}`}>
                Text
              </a>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
