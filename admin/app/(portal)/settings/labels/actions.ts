"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";

export type PickState = { ok?: string; error?: string };
type Kind = "challenge" | "goal";

const UUID = /^[0-9a-f-]{36}$/i;

function table(kind: Kind) {
  return kind === "challenge" ? "affinity_labels" : "goals";
}

async function list(kind: Kind) {
  const { db } = await requireAdmin();
  const q = db.from(table(kind)).select("id, sort_order").order("sort_order").order("name");
  const { data, error } = kind === "challenge" ? await q.eq("family", "challenge") : await q;
  if (error) throw error;
  return data ?? [];
}

function done() {
  revalidatePath("/settings/labels");
  revalidatePath("/members", "layout");
}

export async function addPick(kind: Kind, _: PickState, form: FormData): Promise<PickState> {
  const { db } = await requireAdmin();
  if (kind !== "challenge" && kind !== "goal") return { error: "Unknown list." };
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name) return { error: "Type a name first." };

  const rows = await list(kind);
  const sort_order = rows.length ? Math.max(...rows.map((r) => r.sort_order)) + 1 : 1;
  const values: Record<string, unknown> = { name, sort_order };
  if (kind === "challenge") values.family = "challenge";
  const { error } = await db.from(table(kind)).insert(values);
  if (error) return { error: error.code === "23505" ? "That one's already on a list." : "Couldn't add it. Try again." };
  done();
  return { ok: `Added “${name}”.` };
}

export async function renamePick(kind: Kind, id: string, _: PickState, form: FormData): Promise<PickState> {
  const { db } = await requireAdmin();
  if (!UUID.test(id) || (kind !== "challenge" && kind !== "goal")) return { error: "Unknown item." };
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name) return { error: "The name can't be blank." };
  const { error } = await db.from(table(kind)).update({ name }).eq("id", id);
  if (error) return { error: error.code === "23505" ? "That name is already used." : "Couldn't rename it. Try again." };
  done();
  return { ok: "Renamed." };
}

export async function movePick(kind: Kind, id: string, direction: -1 | 1) {
  const { db } = await requireAdmin();
  if (!UUID.test(id) || (kind !== "challenge" && kind !== "goal")) return;
  const rows = await list(kind);
  const i = rows.findIndex((r) => r.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= rows.length) return;
  [rows[i], rows[j]] = [rows[j], rows[i]];
  // Renumber the whole list 1..n so the order is always clean.
  await Promise.all(rows.map((r, n) => db.from(table(kind)).update({ sort_order: n + 1 }).eq("id", r.id)));
  done();
}

/** Retiring hides an option from new picks but keeps everyone's existing
 * picks, so nothing a member chose disappears without them knowing. */
export async function setPickActive(kind: Kind, id: string, active: boolean) {
  const { db } = await requireAdmin();
  if (!UUID.test(id) || (kind !== "challenge" && kind !== "goal")) return;
  await db.from(table(kind)).update({ is_active: active }).eq("id", id);
  done();
}
