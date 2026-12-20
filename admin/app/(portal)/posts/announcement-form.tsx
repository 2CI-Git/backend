"use client";

import { startTransition, useActionState, useRef, useState, type FormEvent } from "react";
import type { AnnouncementState } from "./compose-actions";
import type { Reach } from "@/lib/data";
import type { Cohort } from "@/lib/types";
import { initials, plural } from "@/lib/format";
import { DateTimeField } from "@/components/date-picker";
import { POST_TYPES, POST_TYPE_LABEL, type PostType } from "@/lib/types";

const TYPE_HINT: Record<PostType, string> = {
  announcement: "Network news. Notifies everyone who has announcements on.",
  prompt: "A question for the network to answer.",
  update: "What's happening with you or with 2CI.",
  resource: "Something worth reading or using.",
  milestone: "A win or a moment worth marking.",
};

export type AnnouncementValues = {
  title: string;
  body: string;
  cohort_id: string | null;
  post_type: PostType;
  send_at: string; // datetime-local, Eastern
  scheduled: boolean;
};

export function AnnouncementForm({
  action,
  initial,
  cohorts,
  councilId,
  reach,
  author,
  savedNotice,
}: {
  action: (state: AnnouncementState, form: FormData) => Promise<AnnouncementState>;
  initial: AnnouncementValues;
  cohorts: Cohort[];
  /** The Council's space (0023), or null before it exists. */
  councilId: string | null;
  reach: Record<string, Reach>;
  author: { name: string; avatarUrl: string | null };
  savedNotice?: string;
}) {
  const [state, formAction, pending] = useActionState(action, savedNotice ? { ok: savedNotice } : {});
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [audience, setAudience] = useState(initial.cohort_id ?? "");
  const [postType, setPostType] = useState<PostType>(initial.post_type);
  const isAnnouncement = postType === "announcement";
  const [later, setLater] = useState(initial.scheduled);
  const [intent, setIntent] = useState<string>("");
  const confirm = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const err = state.fieldErrors ?? {};

  const cohort = cohorts.find((c) => c.id === audience) ?? null;
  const isCouncil = !!councilId && audience === councilId;
  const audienceReach = reach[audience || "all"] ?? { members: 0, phones: 0 };
  // "Cohort 3" or "the Council"; null for the main feed.
  const spaceName = isCouncil ? "the Council" : cohort ? `Cohort ${cohort.number}` : null;
  const audienceName = spaceName ?? "everyone";

  // Submit with the button that was pressed, and keep what was typed if
  // validation fails (React would otherwise reset the form).
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const data = new FormData(event.currentTarget, submitter);
    if (data.get("intent") === "send" && !confirm.current?.open) {
      confirm.current?.showModal();
      return;
    }
    confirm.current?.close();
    setIntent(String(data.get("intent") ?? ""));
    startTransition(() => formAction(data));
  };

  const fieldProps = (name: string) => ({
    id: name,
    name,
    "aria-invalid": err[name] ? true : undefined,
    "aria-describedby": err[name] ? `${name}-error` : `${name}-hint`,
  });
  const fieldNote = (name: string, hint: React.ReactNode) =>
    err[name] ? (
      <p className="hint hint-error" id={`${name}-error`}>
        {err[name]}
      </p>
    ) : (
      <p className="hint" id={`${name}-hint`}>
        {hint}
      </p>
    );

  return (
    <div className="compose">
      <form ref={formRef} onSubmit={onSubmit} className="card card-pad compose-form" noValidate>
        <div className="field">
          <label htmlFor="post_type">Type</label>
          <select
            className="select"
            {...fieldProps("post_type")}
            value={postType}
            onChange={(e) => setPostType(e.target.value as PostType)}
          >
            {POST_TYPES.map((t) => (
              <option key={t} value={t}>
                {POST_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
          {fieldNote("post_type", TYPE_HINT[postType])}
        </div>

        <div className="field">
          <label htmlFor="title">Headline</label>
          <input
            className="input"
            {...fieldProps("title")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Cohort 5 is two months out"
            maxLength={120}
            autoComplete="off"
          />
          {fieldNote(
            "title",
            isAnnouncement
              ? "The bold line on the lock screen and the post title in the feed."
              : "The post title in the feed, and the line under your name in the notification.",
          )}
        </div>

        <div className="field">
          <label htmlFor="body">Message</label>
          <textarea
            className="textarea"
            {...fieldProps("body")}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={8}
            maxLength={4000}
            placeholder="What members should know, in your own words."
          />
          {fieldNote(
            "body",
            isAnnouncement
              ? "The notification shows the first line or two. The whole message is in the feed."
              : "Shows in full in the feed.",
          )}
        </div>

        <div className="field">
          <label htmlFor="audience">Goes to</label>
          <select className="select" {...fieldProps("audience")} value={audience} onChange={(e) => setAudience(e.target.value)}>
            <option value="">Everyone in the network</option>
            {councilId && <option value={councilId}>The Council only</option>}
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                Cohort {c.number} only · {c.city ?? c.name}
              </option>
            ))}
          </select>
          {fieldNote(
            "audience",
            isCouncil
              ? "Posts in the Council's private space. Only Council members see it or get notified."
              : cohort
                ? `Posts in Cohort ${cohort.number}'s private space. Only they see it or get notified.`
                : "Posts at the top of the main feed for every member.",
          )}
        </div>

        <fieldset className="field when">
          <legend className="label">When</legend>
          <div className="when-options">
            <label className={`when-option${!later ? " is-on" : ""}`}>
              <input type="radio" name="when" checked={!later} onChange={() => setLater(false)} />
              <span>
                <strong>Send now</strong>
                <small>Posts and notifies right away.</small>
              </span>
            </label>
            <label className={`when-option${later ? " is-on" : ""}`}>
              <input type="radio" name="when" checked={later} onChange={() => setLater(true)} />
              <span>
                <strong>Schedule</strong>
                <small>Pick a day and time.</small>
              </span>
            </label>
          </div>
          <div className="field" hidden={!later}>
            <label htmlFor="send_at" className="sr-only">
              Send at
            </label>
            <DateTimeField
              id="send_at"
              name="send_at"
              defaultValue={initial.send_at}
              invalid={{ "aria-invalid": fieldProps("send_at")["aria-invalid"], "aria-describedby": fieldProps("send_at")["aria-describedby"] }}
            />
            {fieldNote("send_at", "Eastern time. It goes out within a minute of then.")}
          </div>
        </fieldset>

        <p className="reach">
          Reaches <strong>{plural(audienceReach.members, "member")}</strong>
          {audienceReach.members > 0 && (
            <>
              {" "}
              · {audienceReach.phones === 0 ? "none" : audienceReach.phones} with notifications set up so far
            </>
          )}
        </p>

        <div className="form-actions compose-actions">
          <button className="btn btn-primary" name="intent" value={later ? "schedule" : "send"} disabled={pending}>
            {pending && intent !== "draft" ? (later ? "Scheduling…" : "Sending…") : later ? "Schedule" : "Send now"}
          </button>
          <button className="btn btn-secondary" name="intent" value="draft" disabled={pending}>
            {pending && intent === "draft" ? "Saving…" : "Save draft"}
          </button>
          <div aria-live="polite">
            {state.ok && !pending && <span className="notice notice-ok">{state.ok}</span>}
            {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
          </div>
        </div>

        <dialog ref={confirm} className="confirm" aria-labelledby="confirm-send-title">
          <div className="confirm-body">
            <h2 id="confirm-send-title">Send to {audienceName} now?</h2>
            <p>
              “{title.trim() || "Untitled"}” posts to {isCouncil ? "the Council's space" : cohort ? `Cohort ${cohort.number}'s space` : "the feed"} for{" "}
              {plural(audienceReach.members, "member")}, and phones with notifications on get it right away. You can
              remove the post later, but not unsend the notification.
            </p>
          </div>
          <div className="confirm-actions">
            <button type="button" className="btn btn-secondary" onClick={() => confirm.current?.close()}>
              Not yet
            </button>
            <button className="btn btn-primary" name="intent" value="send" disabled={pending}>
              Send now
            </button>
          </div>
        </dialog>
      </form>

      <Preview
        title={title}
        body={body}
        cohortLabel={isCouncil ? "Council only" : cohort ? `Cohort ${cohort.number} only` : null}
        pushPlace={isCouncil ? "the Council" : cohort ? `Cohort ${cohort.number}` : null}
        postType={postType}
        author={author}
      />
    </div>
  );
}

function Preview({
  title,
  body,
  cohortLabel,
  pushPlace,
  postType,
  author,
}: {
  title: string;
  body: string;
  cohortLabel: string | null;
  /** "Cohort 3" or "the Council", as the push title says it. */
  pushPlace: string | null;
  postType: PostType;
  author: { name: string; avatarUrl: string | null };
}) {
  const shownTitle = title.trim() || "Your headline";
  const shownBody = body.trim() || "Your message";
  // Mirrors the database's push wording (0023).
  const lockTitle =
    postType === "announcement" ? shownTitle : pushPlace ? `${author.name} in ${pushPlace}` : `${author.name} posted`;
  const lockBody = postType === "announcement" ? shownBody : shownTitle;
  return (
    <aside className="preview" aria-label="Preview">
      <p className="preview-label">On the lock screen</p>
      <div className="lock">
        <div className="lock-note">
          <img src="/apple-icon.png" alt="" width={38} height={38} />
          <div className="lock-text">
            <div className="lock-top">
              <strong>{lockTitle}</strong>
              <span>now</span>
            </div>
            <p>{lockBody}</p>
          </div>
        </div>
      </div>

      <p className="preview-label">In the {pushPlace === "the Council" ? "Council space" : cohortLabel ? "cohort space" : "feed"}</p>
      <article className="app-card">
        <div className="app-card-head">
          <span className="app-avatar">{author.avatarUrl ? <img src={author.avatarUrl} alt="" /> : initials(author.name)}</span>
          <div>
            <div className="app-name">
              {author.name} <span className="app-badge">Admin</span>
            </div>
            <div className="app-sub">Just now{cohortLabel ? ` · ${cohortLabel}` : ""}</div>
          </div>
        </div>
        <span className="app-chip">{POST_TYPE_LABEL[postType]}</span>
        <h3>{shownTitle}</h3>
        <p>{shownBody}</p>
        <div className="app-foot">Reply</div>
      </article>
    </aside>
  );
}
