"use client";

import { useEffect } from "react";

/** Tries the app once on load, and keeps a button for when iOS asks first. */
export function OpenInApp({ href }: { href: string }) {
  useEffect(() => {
    window.location.href = href;
  }, [href]);

  return (
    <a href={href} className="btn btn-primary open-app-btn">
      Open the 2CI app
    </a>
  );
}
