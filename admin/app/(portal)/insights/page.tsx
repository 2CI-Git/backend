import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { getRoster } from "@/lib/data";
import { getMetrics } from "@/lib/metrics";
import { getPushStats } from "@/lib/push-stats";
import { Engagement } from "./engagement";

export const metadata: Metadata = { title: "Insights" };

export default async function InsightsPage() {
  const admin = await requireAdmin();
  const roster = await getRoster(admin);
  const [metrics, pushes] = await Promise.all([getMetrics(admin, roster), getPushStats(admin)]);
  return <Engagement metrics={metrics} pushes={pushes} />;
}
