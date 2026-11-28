// Spec: knowledge/components/adyen-digital.md
// The three wiki pages, as one segmented row under the page header (ADR-025). Labels stay short
// so the row fits a 375 px phone.

export const WIKI_PAGES = [
  { href: "/wiki", label: "Guide" },
  { href: "/wiki/payments", label: "Payment story" },
  { href: "/wiki/technical", label: "Technical notes" },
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
