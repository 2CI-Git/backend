"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { systemClient } from "@/lib/admin";

const WEEK = 7 * 24 * 60 * 60 * 1000;

export async function confirmEmail(form: FormData) {
  const token = String(form.get("token") ?? "");
  const hash = createHash("sha256").update(token).digest("hex");
  const since = new Date(Date.now() - WEEK).toISOString();
  const { data } = await systemClient()
    .from("member_emails")
    .update({ confirmed_at: new Date().toISOString(), confirm_token_hash: null })
    .eq("confirm_token_hash", hash)
    .is("confirmed_at", null)
    .gte("confirm_sent_at", since)
    .select("email");
  const email = data?.[0]?.email;
  redirect(email ? `/confirm-email?done=${encodeURIComponent(email)}` : "/confirm-email?expired=1");
}
