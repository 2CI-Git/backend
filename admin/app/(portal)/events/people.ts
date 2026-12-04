import "server-only";
import type { Admin } from "@/lib/admin";

/** Active, real members for audience picking, with what audiences match on. */
export async function getPeople({ db }: Admin) {
  const { data } = await db
    .from("member_profiles")
    .select("id, name, role, area, cohort:cohorts(number)")
    .eq("is_active", true)
    .eq("is_sample", false)
    .order("name");
  return (data ?? []).map((m) => ({
    id: m.id as string,
    name: m.name as string,
    role: m.role as string,
    area: (m.area as string) ?? "",
    cohort: ((m.cohort as unknown as { number: number } | null)?.number ?? null) as number | null,
  }));
}
