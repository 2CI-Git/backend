"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { readTestflightUrl, saveTestflightUrl } from "@/lib/invites";

/** `typed` keeps a rejected link in the box so it can be fixed. */
export type InviteLinkState = { ok?: string; error?: string; typed?: string };

export async function saveInviteLink(_: InviteLinkState, form: FormData): Promise<InviteLinkState> {
  const { db } = await requireAdmin();
  const raw = String(form.get("testflight_url") ?? "").trim();
  const url = raw ? readTestflightUrl(raw) : null;
  if (raw && !url) {
    return { error: "Use the public link from TestFlight. It looks like testflight.apple.com/join/AbCd1234.", typed: raw };
  }
  if (!(await saveTestflightUrl(db, url))) return { error: "Couldn't save. Try again in a moment.", typed: raw };
  revalidatePath("/settings/invites");
  return { ok: url ? "Saved. New invites now use TestFlight." : "Saved. New invites now use the App Store." };
}
