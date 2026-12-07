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
  const [metrics, pushes] = await Promise.all([getMetrics(admin, roster), getPushStats(admin)]);
  return <Overview firstName={admin.name.split(" ")[0]} roster={roster} metrics={metrics} pushes={pushes} />;
}
