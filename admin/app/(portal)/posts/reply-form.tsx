"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { addReply, type ReplyState } from "./actions";

/** A reply box under a post. Posts as you, the same as replying in the app. */
export function ReplyForm({ postId, firstName }: { postId: string; firstName: string }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<ReplyState, FormData>(addReply.bind(null, postId), {});

  // Clear the box once the reply is in.
  useEffect(() => {
    if (state.sentAt) form.current?.reset();
  }, [state.sentAt]);

  return (
    <form ref={form} action={action} className="reply-form">
      <label htmlFor={`${id}-body`} className="sr-only">
        Reply as {firstName}
      </label>
      <textarea
        id={`${id}-body`}
        name="body"
        className="input"
        rows={2}
        maxLength={4000}
        placeholder={`Reply as ${firstName}…`}
        required
      />
      <div className="form-actions">
        <button className="btn btn-primary btn-sm" disabled={pending}>
          {pending ? "Replying…" : "Reply"}
        </button>
        <span className="hint">Everyone in the conversation gets a push, like a reply from the app.</span>
        <div aria-live="polite">
          {state.error && !pending && <span className="notice notice-error">{state.error}</span>}
        </div>
      </div>
    </form>
  );
}
