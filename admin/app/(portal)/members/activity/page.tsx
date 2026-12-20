import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { getRoster } from "@/lib/data";
import { getActivity, WINDOWS, type WindowDays } from "@/lib/activity";
import { ActivityView, SORTS, type SortKey } from "./view";

export const metadata: Metadata = { title: "Activity" };

export default async function ActivityPage({ searchParams }: PageProps<"/members/activity">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

  const days = (WINDOWS as readonly number[]).includes(Number(one(params.days))) ? (Number(one(params.days)) as WindowDays) : 28;
  const sort = (SORTS as readonly string[]).includes(one(params.sort)) ? (one(params.sort) as SortKey) : "status";
  const state = one(params.state);

  const roster = await getRoster(admin);
  const rows = await getActivity(admin, roster, days);
  return <ActivityView rows={rows} days={days} sort={sort} state={state} />;
}
