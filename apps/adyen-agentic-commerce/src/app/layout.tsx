// Spec: knowledge/components/adyen-agentic-commerce.md
import type { Metadata } from "next";
import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { ActivityTracker } from "@/components/ActivityTracker";
import { Icon } from "@/components/ask/AskIcon";
import { AskLauncher, AskPanel } from "@/components/ask/AskPanel";
import { BagSync } from "@/components/BagSync";
import { CartLink } from "@/components/CartLink";
import { DevelopersMenu } from "@/components/DevelopersMenu";
import { MobileMenu } from "@/components/MobileMenu";
import { NavProgress } from "@/components/NavProgress";
import { SeasonalAmbience } from "@/components/motion/SeasonalAmbience";
import { SiteFooter } from "@/components/SiteFooter";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { WebMcpTools } from "@/components/WebMcpTools";
import { DEVELOPER_LINKS } from "@/lib/developerLinks";
import { seasonFor } from "@/lib/seasons";
import { THEME_SCRIPT } from "@/lib/theme";
import { CATEGORIES } from "@/server/catalog/catalog";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Atelier Velune · Agentic Commerce", template: "%s · Atelier Velune" },
  description:
    "A demo fashion store that any AI agent can shop through UCP and PAP, paid on Adyen Sandbox (TEST).",
};

// The season shows on every page, so no page may keep the season of its build (ADR-020).
export const dynamic = "force-dynamic";

// The shop's departments, in the catalogue's order, after the new pieces.
const NAV: [string, string][] = [
  ["/shop?collection=new", "New"],
  ...CATEGORIES.map((c): [string, string] => [`/shop?category=${c.id}`, c.label]),
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Read per request on the server and handed down, so the browser never computes a second season.
  const season = seasonFor();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string, no shopper data. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-paper"
        >
          Skip to content
        </a>
        <SeasonalAmbience seasonId={season.id} />
        <ActivityTracker />
        <p className="site-banner h-[var(--banner-h)] truncate bg-ink px-4 text-center text-[11px] leading-[var(--banner-h)] tracking-[0.08em] text-paper">
          <span className="hidden sm:inline">{season.bannerTagline}</span>
          <span className="sm:hidden">{season.bannerCompact}</span>
        </p>
        {/* Layers (storefront spec): ambience 10, minimised Shopper 30, header and its menus 40,
            open Shopper 50, Pay email modal 60. One line on every width: nothing wraps. The row
            sits on the page's own column, so the wordmark and the bag line up with the content. */}
        <header className="site-header velune-glass sticky top-0 z-40 border-b border-line">
          <div className="page-frame flex flex-nowrap items-center gap-2 py-2 xl:grid xl:grid-cols-[1fr_auto_1fr]">
            <Link
              href="/"
              className="shrink-0 justify-self-start whitespace-nowrap font-serif text-base uppercase tracking-[0.22em] sm:text-xl"
              aria-label="Atelier Velune, home"
            >
              <span className="header-wordmark-long hidden sm:inline">Atelier </span>Velune
            </Link>
            {/* Where to go sits in the centre, the store's technical side last and apart; what
                to do sits on the right, and only the Shopper's door is a filled pill. */}
            <div className="hidden items-center text-sm xl:flex">
              <nav aria-label="Departments" className="flex items-center gap-0.5">
                {NAV.map(([href, label]) => (
                  <Link
                    key={href}
                    href={href}
                    className="inline-flex min-h-10 items-center rounded-full px-3 py-1.5 hover:bg-line/60"
                  >
                    {label}
                  </Link>
                ))}
              </nav>
              <span aria-hidden="true" className="mx-2 h-4 w-px bg-line" />
              <DevelopersMenu />
            </div>
            <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-0.5 sm:gap-1 xl:ml-0 xl:justify-self-end">
              <AskLauncher />
              <div className="hidden sm:block">
                <ThemeSwitch />
              </div>
              <AccountMenu />
              <CartLink />
              <MobileMenu>
                <summary
                  className="icon-btn list-none [&::-webkit-details-marker]:hidden"
                  aria-label="Open menu"
                >
                  <Icon d="M4 7h16 M4 12h16 M4 17h16" />
                </summary>
                <nav
                  aria-label="Mobile navigation"
                  className="menu-pop absolute right-0 top-[calc(100%+8px)] z-30 velune-glass-card grid max-h-[80dvh] w-72 gap-0.5 overflow-y-auto rounded-2xl border border-line p-2 shadow-lg"
                >
                  <p className="eyebrow px-3.5 pt-2 pb-1">Shop</p>
                  {NAV.map(([href, label]) => (
                    <Link
                      key={href}
                      href={href}
                      className="flex min-h-11 items-center rounded-xl px-3.5 py-2 text-sm font-medium hover:bg-line/60"
                    >
                      {label}
                    </Link>
                  ))}
                  <hr className="my-1 border-line" />
                  <p className="eyebrow px-3.5 pt-2 pb-1">Developers</p>
                  {DEVELOPER_LINKS.map(([href, label]) => (
                    <a
                      key={href}
                      href={href}
                      className="flex min-h-11 items-center rounded-xl px-3.5 py-2 text-sm hover:bg-line/60"
                    >
                      {label}
                    </a>
                  ))}
                  <div className="flex min-h-11 items-center justify-between px-3.5 text-sm sm:hidden">
                    Theme
                    <ThemeSwitch />
                  </div>
                </nav>
              </MobileMenu>
            </div>
          </div>
          <NavProgress />
        </header>
        <main id="main-content" className="page-frame py-8 sm:py-10">
          {children}
        </main>
        <WebMcpTools />
        <BagSync />
        <AskPanel />
        <SiteFooter departments={NAV} />
      </body>
    </html>
  );
}
