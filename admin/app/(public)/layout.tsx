import Link from "next/link";

/** Public reading pages (privacy, support): no sign-in, no portal chrome. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="doc-page">
      <header className="doc-head">
        <Link href="https://the2ci.com" aria-label="The Second Circle Institute">
          <img src="/brand/2ci-wordmark-white.svg" alt="2CI" width={84} height={36} />
        </Link>
      </header>
      <main className="doc">{children}</main>
      <footer className="doc-foot">
        <Link href="/privacy">Privacy</Link>
        <Link href="/support">Support</Link>
        <span>© {new Date().getFullYear()} OtterBear Enterprises</span>
      </footer>
    </div>
  );
}
