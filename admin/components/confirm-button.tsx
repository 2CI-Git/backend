"use client";

import { useRef, useTransition } from "react";

/**
 * A button that asks before running a server action. The dialog names what
 * will happen in plain words, so nothing destructive happens on one click.
 */
export function ConfirmButton({
  action,
  title,
  body,
  confirmLabel,
  children,
  className = "btn btn-danger btn-sm",
}: {
  action: () => Promise<unknown>;
  title: string;
  body: string;
  confirmLabel: string;
  children: React.ReactNode;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <button type="button" className={className} onClick={() => dialog.current?.showModal()} disabled={pending}>
        {pending ? "Working…" : children}
      </button>
      <dialog ref={dialog} className="confirm" onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
        <div className="confirm-body">
          <h2>{title}</h2>
          <p>{body}</p>
        </div>
        <div className="confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await action();
                dialog.current?.close();
              })
            }
          >
            {confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
