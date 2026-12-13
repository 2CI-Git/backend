"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";

/**
 * Resets the sample network (the App Review and demo login's world) to its
 * starting state. Touches only sample rows; see migration 0021.
 */
export async function resetSampleNetwork(): Promise<{ error?: string }> {
  const { db, profileId } = await requireAdmin();
  const { error } = await db.rpc("reset_sample_network", { p_source: "portal", p_run_by: profileId });
  if (error) return { error: "The reset didn't run. The database update for it may not be applied yet." };
  revalidatePath("/");
  return {};
}
