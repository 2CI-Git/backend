import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { Nav } from "@/components/nav";
import { JumpTo, type JumpPerson } from "@/components/jump-to";
import { countNewFeedback } from "@/lib/data";

export default async function PortalLayout({ children }: LayoutProps<"/">) {
  const admin = await requireAdmin();
  const [newFeedback, people] = await Promise.all([
    countNewFeedback(admin),
    admin.db
      .from("member_profiles")
      .select("id, name, avatar_url, title, company, city")
      .eq("is_sample", false)
      .order("name"),
  ]);
  const jump: JumpPerson[] = (people.data ?? []).map((p) => {
    const work = [p.title, p.company].filter(Boolean).join(", ");
    return {
      id: p.id,
      name: p.name,
      avatar_url: p.avatar_url || null,
      sub: [work, p.city].filter(Boolean).join(" · ") || "Member",
      search: [p.company, p.title, p.city].filter(Boolean).join(" · "),
    };
  });

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link href="/" className="sidebar-brand" aria-label="2CI Admin home">
          <img src="/brand/2ci-wordmark-white.svg" alt="2CI" width={104} height={44} />
          <span>Admin</span>
        </Link>
        <JumpTo people={jump} />
        <Nav counts={{ "/": newFeedback }} />
        <div className="sidebar-foot">
          <strong>{admin.name}</strong>
          <form action="/auth/signout" method="post">
            <button type="submit">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="main">
        <div className="page">{children}</div>
      </main>
    </div>
  );
}
