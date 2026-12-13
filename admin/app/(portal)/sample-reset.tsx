"use client";

import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { resetSampleNetwork } from "./sample-actions";

export function SampleReset() {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ConfirmButton
        className="btn btn-secondary btn-sm"
        title="Reset the sample network?"
        body="The sample members, posts, replies, events, and RSVPs go back to how they started, with dates moved to today. Anything added from the demo sign-in is cleared, but its profile stays as it is. Real members and their posts aren’t touched."
        confirmLabel="Reset sample data"
        action={async () => {
          const result = await resetSampleNetwork();
          setError(result.error ?? null);
        }}
      >
        Reset sample data
      </ConfirmButton>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
