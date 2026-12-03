import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getRoster, getWeeklyActive } from "@/lib/data";
import { Avatar } from "@/components/avatar";
import { WauChart } from "@/components/wau-chart";
import { plural } from "@/lib/format";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage() {
  const admin = await requireAdmin();
  const roster = await getRoster(admin);
  const wau = await getWeeklyActive(admin, roster);

  const count = (s: string) => roster.filter((r) => r.access === s).length;
  const joined = count("joined");
  const invited = count("invited");
  const notInvited = count("not-invited");
  const change = wau.current.active - wau.previous;
  const firstName = admin.name.split(" ")[0];

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Overview</p>
          <h1>Good to see you, {firstName}</h1>
          <p className="lede">How the network is showing up, and who still needs an invite.</p>
        </div>
      </header>

      <section className="stats" aria-label="This week">
        <div className="card stat stat-hero">
          <p className="stat-label">Weekly active members</p>
          <p className="stat-value">
            {wau.current.active}
            <small>of {wau.current.eligible}</small>
          </p>
          <p className="stat-note">
            {change === 0
              ? "Same as the week before"
              : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)} from the week before`}
          </p>
        </div>
        <Link href="/members?status=joined" className="card stat" style={{ textDecoration: "none" }}>
          <p className="stat-label">Joined</p>
          <p className="stat-value">{joined}</p>
          <p className="stat-note">Signed in at least once</p>
        </Link>
        <Link href="/members?status=invited" className="card stat" style={{ textDecoration: "none" }}>
          <p className="stat-label">Invited</p>
          <p className="stat-value">{invited}</p>
          <p className="stat-note">Yet to sign in</p>
        </Link>
        <Link href="/members?status=not-invited" className="card stat" style={{ textDecoration: "none" }}>
          <p className="stat-label">Not invited</p>
          <p className="stat-value">{notInvited}</p>
          <p className="stat-note">Ready when you are</p>
        </Link>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Weekly active members</h2>
            <p>Anyone who opened the app in the seven days ending that week. This is the number that matters.</p>
          </div>
        </div>
        <div className="card chart">
          <WauChart trend={wau.trend} total={wau.current.eligible} />
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Active this week</h2>
            <p>{plural(wau.current.active, "person", "people")} opened the app in the last seven days.</p>
          </div>
        </div>
        <div className="card card-pad">
          {wau.current.people.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Nobody yet this week. Once members start opening the app, they&rsquo;ll show up here.
            </p>
          ) : (
            <div className="people">
              {wau.current.people.map((p) => (
                <Link key={p.id} href={`/members/${p.id}`} className="person-chip">
                  <Avatar name={p.name} url={p.avatar_url} />
                  {p.name}
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
