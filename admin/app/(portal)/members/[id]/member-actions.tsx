"use client";

import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { inviteMember, setMemberActive, type FormState } from "../actions";
import type { AccessStatus } from "@/lib/types";

export function MemberActions({
  id,
  name,
  email,
  access,
  isActive,
  isSelf,
}: {
  id: string;
  name: string;
  email: string;
  access: AccessStatus;
  isActive: boolean;
  isSelf: boolean;
}) {
  const [result, setResult] = useState<FormState>({});
  const [pending, start] = useTransition();
  const first = name.split(" ")[0];

  const invite = () => start(async () => setResult(await inviteMember(id)));

  return (
    <div className="form-actions" style={{ justifyContent: "flex-end" }}>
      <div aria-live="polite">
        {result.ok && <span className="notice notice-ok">{result.ok}</span>}
        {result.error && <span className="notice notice-error">{result.error}</span>}
      </div>
      {access === "not-invited" && (
        <ConfirmButton
          className="btn btn-primary"
          title={`Invite ${first}?`}
          body={`We'll email ${email} a link to set up the 2CI app, and their profile becomes visible to other members. Check it first, since it's the first thing they'll see.`}
          confirmLabel="Send invite"
          action={async () => setResult(await inviteMember(id))}
        >
          Send invite
        </ConfirmButton>
      )}
      {access === "invited" && (
        <button className="btn btn-secondary" onClick={invite} disabled={pending}>
          {pending ? "Sending…" : "Resend invite"}
        </button>
      )}
      {access === "deactivated" ? (
        <ConfirmButton
          className="btn btn-secondary"
          title={`Reactivate ${first}?`}
          body="They'll reappear in the directory and can sign in again. Their profile, posts, and picks are as they left them."
          confirmLabel="Reactivate"
          action={async () => setResult(await setMemberActive(id, true))}
        >
          Reactivate
        </ConfirmButton>
      ) : (
        !isSelf && !(access === "not-invited" && !isActive) && (
          <ConfirmButton
            className="btn btn-danger"
            title={`Deactivate ${first}?`}
            body="They'll disappear from the directory and won't be able to sign in. Nothing is deleted, and you can reactivate them at any time."
            confirmLabel="Deactivate"
            action={async () => setResult(await setMemberActive(id, false))}
          >
            Deactivate
          </ConfirmButton>
        )
      )}
    </div>
  );
}
