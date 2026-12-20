"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { COHORT_STATUSES, type CohortStatus } from "@/lib/types";

export type CohortState = { ok?: string; error?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Blank, or exactly one emoji (flags and skin tones count as one). */
function readEmoji(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "";
  const parts = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(value)];
  if (parts.length !== 1 || value.length > 16) return null;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value) ? value : null;
}

function read(form: FormData) {
  const number = Number(form.get("number"));
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  const city = String(form.get("city") ?? "").trim().slice(0, 80) || null;
  const starts_on = String(form.get("starts_on") ?? "") || null;
  const ends_on = String(form.get("ends_on") ?? "") || null;
  const status = String(form.get("status") ?? "") as CohortStatus;
  const emoji = readEmoji(String(form.get("emoji") ?? ""));

  if (!Number.isInteger(number) || number < 1 || number > 999) return { error: "Cohort number must be a whole number, 1 or more." };
  if (!name) return { error: "Give the cohort a name, like “Charlotte Feb 2027”." };
  if ((starts_on && !DATE.test(starts_on)) || (ends_on && !DATE.test(ends_on))) return { error: "Check the dates." };
  if (starts_on && ends_on && ends_on < starts_on) return { error: "The last day can't be before the first day." };
  if (ends_on && !starts_on) return { error: "Add a first day too, or clear the last day." };
  if (!COHORT_STATUSES.includes(status)) return { error: "Pick a status." };
  if (emoji === null) return { error: "Emoji takes a single emoji, like 🌵, or leave it blank." };
  return { values: { number, name, city, starts_on, ends_on, status, emoji } };
}

function friendly(error: { code?: string; message?: string }) {
  if (error.code === "23505") return "Another cohort already has that number.";
  return "Couldn't save. Try again in a moment.";
}

export async function saveCohort(id: string | null, _: CohortState, form: FormData): Promise<CohortState> {
  const { db } = await requireAdmin();
  const parsed = read(form);
  if ("error" in parsed) return { error: parsed.error };

  const { error } = id
    ? await db.from("cohorts").update(parsed.values).eq("id", id)
    : await db.from("cohorts").insert(parsed.values);
  if (error) return { error: friendly(error) };

  revalidatePath("/settings/cohorts");
  revalidatePath("/members");
  return { ok: id ? "Saved." : `Cohort ${parsed.values.number} added.` };
}
