import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { getRoster } from "@/lib/data";
import { getMetrics } from "@/lib/metrics";
import { Overview } from "./overview";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage() {
  const admin = await requireAdmin();
  const roster = await getRoster(admin);
  const metrics = await getMetrics(admin, roster);
  return <Overview firstName={admin.name.split(" ")[0]} roster={roster} metrics={metrics} />;
}
