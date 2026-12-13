import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { getRoster } from "@/lib/data";
import { getMetrics } from "@/lib/metrics";
import { getPushStats } from "@/lib/push-stats";
import { Overview } from "./overview";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage() {
  const admin = await requireAdmin();
  const roster = await getRoster(admin);
  const [metrics, pushes, lastReset] = await Promise.all([
    getMetrics(admin, roster),
    getPushStats(admin),
    admin.db.from("sample_resets").select("ran_at, source").order("ran_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const sample = lastReset.error ? null : { ranAt: lastReset.data?.ran_at ?? null, source: lastReset.data?.source ?? null };
  return (
    <Overview
      firstName={admin.name.split(" ")[0]}
      roster={roster}
      metrics={metrics}
      pushes={pushes}
      sample={sample}
    />
  );
}
