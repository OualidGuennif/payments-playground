// Spec: knowledge/components/adyen-digital.md
// The two wiki pages, as one segmented row under the page header (ADR-027). The row scrolls
// sideways before it wraps, so both labels stay on one line on a 375 px phone.
import { TIPS_TITLE } from "./tips.ts";

export const WIKI_PAGES = [
  { href: "/wiki", label: "Guide" },
  { href: "/wiki/tips", label: TIPS_TITLE },
] as const;

export type WikiPath = (typeof WIKI_PAGES)[number]["href"];

export function WikiNav(props: { current: WikiPath }) {
  return (
    <nav className="wk-nav" aria-label="Wiki">
      {WIKI_PAGES.map((page) => (
        <a
          key={page.href}
          href={page.href}
          aria-current={page.href === props.current ? "page" : undefined}
        >
          {page.label}
        </a>
      ))}
    </nav>
  );
}
