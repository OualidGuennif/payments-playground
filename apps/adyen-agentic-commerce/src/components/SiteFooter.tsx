// Spec: knowledge/components/agentic-storefront.md
// The store's footer (owner, 2026-12-03, after Apple's Human Interface Guidelines: clarity, one
// grid, quiet type, 44 px targets under a finger). The brand with one line, then three groups of
// links on the page's own column, then one row with the copyright. No sandbox line: it is on
// /legal.
import Link from "next/link";
import { DEVELOPER_LINKS } from "@/lib/developerLinks";

const HELP: [string, string][] = [
  ["/legal#returns", "Returns"],
  ["/legal#terms", "Terms of service"],
  ["/legal#privacy", "Privacy"],
];

// A finger gets 44 px; a pointer gets a denser list, as a footer's long lists read better.
const LINK =
  "inline-flex min-h-11 items-center text-sm text-muted transition-colors hover:text-ink sm:min-h-0 sm:py-1.5";

function Group({ title, links }: { title: string; links: readonly (readonly [string, string])[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="font-sans text-xs font-semibold text-ink">{title}</h2>
      <ul className="mt-1 sm:mt-2">
        {links.map(([href, label]) => (
          <li key={href}>
            {/* The feed is an API response, not a page: a plain link, as in the header. */}
            {href.startsWith("/api/") ? (
              <a href={href} className={LINK}>
                {label}
              </a>
            ) : (
              <Link href={href} className={LINK}>
                {label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function SiteFooter({ departments }: { departments: [string, string][] }) {
  return (
    <footer className="site-footer mt-16 border-t border-line">
      <div className="page-frame grid grid-cols-2 gap-x-6 gap-y-10 py-12 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] sm:py-14">
        <div className="col-span-2 sm:col-span-1">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center font-serif text-lg uppercase tracking-[0.22em] sm:min-h-0"
          >
            Atelier Velune
          </Link>
          <p className="mt-1 max-w-[28ch] text-sm leading-relaxed text-muted sm:mt-3">
            A demo fashion store you can shop yourself or through your AI agent.
          </p>
        </div>
        <Group title="Shop" links={departments} />
        <Group title="Help" links={HELP} />
        <div className="col-span-2 sm:col-span-1">
          <Group title="Developers" links={DEVELOPER_LINKS.map(([href, label]) => [href, label])} />
        </div>
      </div>
      <div className="page-frame">
        <p className="border-t border-line py-5 text-xs text-muted">
          © {new Date().getFullYear()} Atelier Velune
        </p>
      </div>
    </footer>
  );
}
