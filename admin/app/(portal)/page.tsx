import type { Metadata } from "next";
import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/admin";
import { getRoster } from "@/lib/data";
import { getHome } from "@/lib/home";
import { SINCE_COOKIE } from "@/lib/visit";
import { HomeView, RANGES, type Range } from "./home";

export const metadata: Metadata = { title: "Home" };

const DAY = 86_400_000;
/** Past this, "since you were last here" is more history than catching up. */
const LONGEST = 90 * DAY;

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const now = new Date();

  const lastVisit = Date.parse((await cookies()).get(SINCE_COOKIE)?.value ?? "");
  const hasLast = Number.isFinite(lastVisit);
  const asked = (RANGES as readonly string[]).includes(String(params.range)) ? (params.range as Range) : null;
  const range: Range = asked ?? (hasLast ? "last" : "week");
  const start =
    range === "last" && hasLast
      ? Math.max(lastVisit, now.getTime() - LONGEST)
      : now.getTime() - (range === "month" ? 30 : 7) * DAY;

  const roster = await getRoster(admin);
  const home = await getHome(admin, roster, new Date(start).toISOString(), now);

  return (
    <HomeView
      firstName={admin.name.split(" ")[0] || "there"}
      home={home}
      range={range}
      start={new Date(start).toISOString()}
      hasLast={hasLast}
    />
  );
}
