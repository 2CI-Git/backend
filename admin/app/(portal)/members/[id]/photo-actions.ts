"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";

// An admin adds or replaces a member's photo from the portal. The browser
// shrinks the picture to at most 800px and sends a JPEG, the same size the
// app uploads, and it lands where the app and the LinkedIn step save it:
// avatars/<profile id>/avatar.jpg. A member can replace it from the app later.

const UUID = /^[0-9a-f-]{36}$/i;
const MAX_BYTES = 2 * 1024 * 1024;

export type PhotoResult = { ok?: string; error?: string };

async function memberFor(id: string) {
  const admin = await requireAdmin();
  if (!UUID.test(id)) return { admin, member: null };
  const { data: member } = await admin.db
    .from("member_profiles")
    .select("id, name, is_sample")
    .eq("id", id)
    .maybeSingle();
  return { admin, member: member && !member.is_sample ? member : null };
}

function refresh(id: string) {
  revalidatePath("/members");
  revalidatePath(`/members/${id}`);
}

export async function setMemberPhoto(id: string, form: FormData): Promise<PhotoResult> {
  const { admin, member } = await memberFor(id);
  if (!member) return { error: "That member couldn't be found." };

  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Pick a photo first." };
  if (file.size > MAX_BYTES) return { error: "That photo is too large. Try a smaller one." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  // JPEG files start FF D8 FF. The browser always converts to JPEG first,
  // so anything else didn't come from this page.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return { error: "That file isn't a photo this page can use." };
  }

  const path = `${member.id}/avatar.jpg`;
  const upload = await admin.db.storage
    .from("avatars")
    .upload(path, bytes, { contentType: "image/jpeg", upsert: true, cacheControl: "3600" });
  if (upload.error) {
    console.error("[photo] upload failed", upload.error);
    return { error: "The photo didn't save. Try again." };
  }

  const { data } = admin.db.storage.from("avatars").getPublicUrl(path);
  const { error } = await admin.db
    .from("member_profiles")
    .update({ avatar_url: `${data.publicUrl}?v=${Math.floor(Date.now() / 1000)}` })
    .eq("id", member.id);
  if (error) {
    console.error("[photo] profile update failed", error);
    return { error: "The photo uploaded but didn't attach to the profile. Try again." };
  }

  refresh(member.id);
  return { ok: "Photo saved." };
}

export async function removeMemberPhoto(id: string): Promise<PhotoResult> {
  const { admin, member } = await memberFor(id);
  if (!member) return { error: "That member couldn't be found." };

  const { error } = await admin.db.from("member_profiles").update({ avatar_url: "" }).eq("id", member.id);
  if (error) {
    console.error("[photo] remove failed", error);
    return { error: "The photo wasn't removed. Try again." };
  }
  // The profile no longer points at the file, so a failed delete only leaves
  // an orphan in storage; it doesn't show anywhere.
  const removed = await admin.db.storage.from("avatars").remove([`${member.id}/avatar.jpg`]);
  if (removed.error) console.error("[photo] storage remove failed", removed.error);

  refresh(member.id);
  return { ok: "Photo removed. Their initials show instead." };
}
