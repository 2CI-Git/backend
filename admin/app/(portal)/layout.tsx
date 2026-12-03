import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { Nav } from "@/components/nav";

export default async function PortalLayout({ children }: LayoutProps<"/">) {
  const admin = await requireAdmin();
  return (
    <div className="shell">
      <aside className="sidebar">
        <Link href="/" className="sidebar-brand" aria-label="2CI Admin home">
          <img src="/brand/2ci-wordmark-white.svg" alt="2CI" width={104} height={44} />
          <span>Admin</span>
        </Link>
        <Nav />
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
