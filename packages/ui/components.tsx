// Spec: knowledge/components/ui-package.md
"use client";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

interface TestDataLink {
  href: string;
  label: string;
  /** Nothing on a phone can install a Chrome extension. */
  needsExtensions?: boolean;
}

const TEST_DATA_LINKS: TestDataLink[] = [
  {
    href: "https://chromewebstore.google.com/detail/adyen-test-cards/icllkfleeahmemjgoibajcmeoehkeoag",
    label: "Card dataset (Chrome extension)",
    needsExtensions: true,
  },
  {
    href: "https://docs.adyen.com/development-resources/test-cards-and-credentials/test-card-numbers",
    label: "Card dataset (Adyen docs)",
  },
  {
    href: "https://docs.adyen.com/development-resources/test-cards-and-credentials/alternative-payment-method-credentials",
    label: "Alt. payment dataset (Adyen docs)",
  },
  {
    href: "https://docs.klarna.com/resources/developer-tools/sample-data/sample-customer-data/#all-countries",
    label: "Klarna dataset (phone numbers)",
  },
];

/**
 * A Chrome Web Store listing is dead weight on a touch device: nothing there
 * can install an extension. Dropped with a media query rather than a hook,
 * because this menu also renders outside islands, where nothing hydrates.
 */
const EXTENSION_LINK_CSS =
  "@media (pointer: coarse), (max-width: 760px) { .header-tools__menu a[data-needs-extensions] { display: none; } }";

export function TestDataAndTools() {
  return (
    <>
      <style>{EXTENSION_LINK_CSS}</style>
      <details className="header-tools">
        <summary className="header-tools__toggle">Testing dataset</summary>
        <div className="header-tools__menu">
          {TEST_DATA_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              data-needs-extensions={link.needsExtensions ? "" : undefined}
            >
              {link.label}
            </a>
          ))}
        </div>
      </details>
    </>
  );
}

/**
 * The same text as the repository's disclaimer, served by the site itself.
 *
 * Anyone who reaches a deployed playground sees a working checkout, real
 * payment methods and an Adyen wordmark; nothing on screen otherwise says it is
 * a test harness rather than a product, or who carries the obligations if they
 * copy it. A link in a README does not reach them, this page does. Every app
 * mounts it at /disclaimer.
 */
export function DisclaimerPage(props: { appName: string; repositoryUrl?: string }) {
  return (
    <article className="legal">
      <h1>Disclaimer</h1>
      <p className="legal__lede">
        <strong>{props.appName}</strong> is a playground for exploring and testing Adyen
        integrations against the Adyen <strong>TEST</strong> environment. It is not a product, not a
        reference or certified integration, and it is not intended to be deployed to production as
        it stands.
      </p>

      <h2>No real money, no real cards</h2>
      <p>
        Every endpoint and credential here targets Adyen TEST. No payment made in this playground
        moves money, and no real card details are collected: card fields are rendered by Adyen
        inside their own iframes and never reach this application.
      </p>

      <h2>Not an Adyen product</h2>
      <p>
        This is an independent project. It is not built, reviewed, endorsed or supported by Adyen,
        and it is not covered by any Adyen support agreement or service level.{" "}
        <a href="https://docs.adyen.com/" target="_blank" rel="noopener noreferrer">
          Adyen's own documentation
        </a>{" "}
        and Customer Area are the authoritative sources; wherever they and this application
        disagree, Adyen is right.
      </p>

      <h2>If you reuse any of it</h2>
      <p>
        You alone remain responsible for your own payment stack. That includes, without limitation:
      </p>
      <ul>
        <li>PCI DSS scope, obligations and validation for your integration</li>
        <li>regulatory compliance, including PSD2/SCA, consumer protection, tax and local rules</li>
        <li>security review, penetration testing, secret management, access control, monitoring</li>
        <li>data protection and privacy, including GDPR for any personal data you process</li>
        <li>correctness, availability and error handling of your own payment flows</li>
        <li>your agreements with Adyen and with every payment method you enable</li>
      </ul>
      <p>
        Nothing in this application reduces those obligations, and no control in its code should be
        relied on as a compliance measure.
      </p>

      <h2>No warranty, no liability</h2>
      <p>
        Provided <strong>as is</strong>, without warranty of any kind, under the MIT Licence. The
        authors accept no liability for any claim, damage, financial loss, chargeback, outage,
        regulatory penalty or other consequence arising from its use, in test or in production.
      </p>

      {props.repositoryUrl ? (
        <p className="legal__source">
          Source and full terms:{" "}
          <a href={props.repositoryUrl} target="_blank" rel="noopener noreferrer">
            {props.repositoryUrl.replace(/^https?:\/\//, "")}
          </a>
        </p>
      ) : null}
    </article>
  );
}

/**
 * The light/dark switch. Its position and aria-checked come from the theme
 * script, not from props, so it is correct on first paint and needs no island.
 */
export function ThemeToggle() {
  return (
    <button
      type="button"
      className="theme-toggle"
      // biome-ignore lint/a11y/useAriaPropsForRole: THEME_SCRIPT sets aria-checked before hydration.
      role="switch"
      data-theme-toggle
      aria-label="Dark mode"
      title="Dark mode"
      // THEME_SCRIPT sets aria-checked before React hydrates; React leaves it alone afterwards.
      suppressHydrationWarning
    >
      <span className="theme-toggle__track" aria-hidden="true">
        <span className="theme-toggle__thumb">
          <svg
            className="theme-toggle__sun"
            viewBox="0 0 24 24"
            width="14"
            height="14"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="4.2" fill="currentColor" />
            <path
              d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
          <svg
            className="theme-toggle__moon"
            viewBox="0 0 24 24"
            width="14"
            height="14"
            aria-hidden="true"
          >
            <path
              d="M20.3 14.6A8.5 8.5 0 0 1 9.4 3.7a8.5 8.5 0 1 0 10.9 10.9z"
              fill="currentColor"
            />
          </svg>
        </span>
      </span>
    </button>
  );
}

/**
 * Light, dark or auto (the system's), one after the other, on one round button: the icon is the
 * mode in use. The theme script moves it, names it for screen readers and stores the choice, so
 * it is right on first paint and needs no island. CSS shows the icon of `data-theme-mode`.
 */
export function ThemeCycle() {
  return (
    <button
      type="button"
      className="shell-icon-button theme-cycle"
      data-theme-cycle
      aria-label="Theme"
      title="Theme"
      // THEME_SCRIPT writes the label of the mode in use before React hydrates.
      suppressHydrationWarning
    >
      <svg
        className="theme-cycle__icon theme-cycle__icon--light"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </svg>
      <svg
        className="theme-cycle__icon theme-cycle__icon--dark"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      </svg>
      <svg
        className="theme-cycle__icon theme-cycle__icon--auto"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8" />
        <path className="theme-cycle__half" d="M12 4a8 8 0 0 1 0 16Z" />
      </svg>
    </button>
  );
}

/**
 * Always on screen, on every page and every width: a screenshot of these
 * playgrounds must never be mistakable for a live checkout.
 */
export function TestPill() {
  return (
    <span
      className="env-pill"
      title="Test environment only, never use production credentials or live endpoints."
    >
      Sandbox
    </span>
  );
}

/**
 * The playgrounds' own mark, not Adyen's.
 *
 * A logo in a site's header is a claim of identity, not a description of what
 * the site talks about, "Adyen" beside a "DEMOS" chip reads as an Adyen
 * product line, which is exactly the impression these are not entitled to
 * give. Adyen still appears wherever it is genuinely descriptive: the SDK
 * version, links to their docs, and the payment-method logos the SDK renders
 * itself.
 */
export function PlaygroundWordmark(props: { label: string }) {
  return (
    <span className="wordmark">
      <span className="wordmark__dot" aria-hidden="true" />
      <span className="wordmark__text">{props.label}</span>
    </span>
  );
}

const NAV = [
  { href: "/", label: "Home" },
  { href: "/back-office", label: "Back Office" },
] as const;

const DOCS_URL = "https://docs.adyen.com";

/** A header section: a page of this app, or another site (an absolute URL) opened in a new tab. */
export type ShellLink = { label: string; href: string };

const isExternal = (href: string) => /^https?:\/\//.test(href);

function ShellLinks(props: { nav: readonly ShellLink[]; currentPath: string }) {
  return props.nav.map((item) =>
    isExternal(item.href) ? (
      <a
        key={item.href}
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${item.label} (new tab)`}
      >
        {item.label}
        <span className="shell-nav__out" aria-hidden="true">
          ↗
        </span>
      </a>
    ) : (
      <a
        key={item.href}
        href={item.href}
        aria-current={props.currentPath === item.href ? "page" : undefined}
      >
        {item.label}
      </a>
    ),
  );
}

function SlidersIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20M15 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM9 13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zm8.1-2.3.1-.9-.1-.9 2-1.6-2-3.4-2.4.9a7.6 7.6 0 0 0-1.6-.9L15.7 3h-3.9l-.4 2.5c-.6.2-1.1.5-1.6.9l-2.4-.9-2 3.4 2 1.6-.1.9.1.9-2 1.6 2 3.4 2.4-.9c.5.4 1 .7 1.6.9l.4 2.5h3.9l.4-2.5c.6-.2 1.1-.5 1.6-.9l2.4.9 2-3.4z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppShell(props: {
  title: string;
  currentPath: string;
  children: ReactNode;
  compact?: boolean;
  /**
   * Digital's header: one centred capsule on every page, the front page included (owner,
   * 2026-11-29): the sections of `nav`, then the theme button and settings. No name and no
   * pill: the environment pill moves to the footer.
   */
  minimal?: boolean;
  /** The minimal header's sections, in order; Home and Back Office when none is given. */
  nav?: readonly ShellLink[];
  /** One control of the app's own in the footer, after its links. */
  footerAction?: ReactNode;
  /** The minimal header's own controls (digital: like and feedback), before the theme. */
  headerActions?: ReactNode;
}) {
  const current = (href: string) => (props.currentPath === href ? "page" : undefined);
  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      {props.minimal ? (
        <MinimalHeader
          currentPath={props.currentPath}
          nav={props.nav ?? NAV}
          actions={props.headerActions}
        />
      ) : (
        <header className="shell-header">
          <div className="shell-header__bar">
            <div className="shell-header__start">
              <a className="brand" href="/" aria-label={props.title}>
                <PlaygroundWordmark label={props.title} />
              </a>
              <TestPill />
            </div>
            <nav className="shell-nav" aria-label="Main navigation">
              {NAV.map((item) => (
                <a key={item.href} href={item.href} aria-current={current(item.href)}>
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="shell-header__actions">
              <TestDataAndTools />
              <ThemeToggle />
              <a
                className="shell-icon-button shell-settings"
                href="/settings"
                aria-label="Settings"
                title="Settings"
                aria-current={current("/settings")}
              >
                <GearIcon />
              </a>
              <details className="shell-menu">
                <summary className="shell-icon-button" aria-label="Menu">
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                    <path
                      d="M4 8h16M4 16h16"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </summary>
                <nav className="shell-menu__sheet" aria-label="Menu">
                  {NAV.map((item) => (
                    <a key={item.href} href={item.href} aria-current={current(item.href)}>
                      {item.label}
                    </a>
                  ))}
                  <a href="/settings" aria-current={current("/settings")}>
                    Settings
                  </a>
                  <a href="/wiki" aria-current={current("/wiki")}>
                    Wiki
                  </a>
                  <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">
                    Adyen docs ↗
                  </a>
                </nav>
              </details>
            </div>
          </div>
        </header>
      )}
      <div className={props.compact ? "app-frame app-frame--compact" : "app-frame"}>
        <div className="app-content">
          <main id="main-content" tabIndex={-1}>
            {props.children}
          </main>
          <footer className="app-footer">
            <span className="app-footer__meta">
              {props.minimal ? <TestPill /> : null}
              Adyen Web 6.48.1 · Checkout API v72
            </span>
            <nav className="app-footer__links" aria-label="Footer">
              <a href="/wiki" aria-current={current("/wiki")}>
                Wiki
              </a>
              <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">
                Adyen docs ↗
              </a>
              <a href="/disclaimer" aria-current={current("/disclaimer")}>
                Disclaimer
              </a>
            </nav>
            {/* After the links in the source too, so the focus order is the order on screen. */}
            {props.footerAction}
          </footer>
        </div>
      </div>
    </>
  );
}

function MinimalHeader(props: {
  currentPath: string;
  nav: readonly ShellLink[];
  actions?: ReactNode;
}) {
  const here = props.nav.find((item) => item.href === props.currentPath);
  return (
    <header className="shell-header shell-header--minimal">
      <div className="shell-glass shell-dock">
        <nav className="shell-nav" aria-label="Main navigation">
          <ShellLinks nav={props.nav} currentPath={props.currentPath} />
        </nav>
        {/* Under 760 px the sections fold into this menu, named after the page being read. */}
        <details className="shell-menu">
          <summary className="shell-dock__here" aria-label={here ? `Menu: ${here.label}` : "Menu"}>
            {here?.label ?? "Menu"}
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                d="m7 10 5 5 5-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </summary>
          <nav className="shell-menu__sheet" aria-label="Menu">
            <ShellLinks nav={props.nav} currentPath={props.currentPath} />
          </nav>
        </details>
        <span className="shell-dock__rule" aria-hidden="true" />
        {props.actions}
        <ThemeCycle />
        <a
          className="shell-icon-button"
          href="/settings"
          aria-label="Settings"
          title="Settings"
          aria-current={props.currentPath === "/settings" ? "page" : undefined}
        >
          <SlidersIcon />
        </a>
      </div>
    </header>
  );
}

export function PageHeader(props: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {props.eyebrow ? <span className="eyebrow">{props.eyebrow}</span> : null}
        <h1>{props.title}</h1>
        <p>{props.description}</p>
      </div>
      {props.actions ? <div className="page-actions">{props.actions}</div> : null}
    </header>
  );
}

export function StatusPill(props: {
  children: ReactNode;
  tone?: "neutral" | "positive" | "warning" | "danger" | "info";
}) {
  return (
    <span className={`status-pill status-pill--${props.tone ?? "neutral"}`}>{props.children}</span>
  );
}

export function EmptyState(props: { title: string; description: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon" aria-hidden="true">
        ◎
      </span>
      <h2>{props.title}</h2>
      <p>{props.description}</p>
      {props.children}
    </div>
  );
}

export function Field(props: {
  label: string;
  hint?: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={props.htmlFor}>{props.label}</label>
      {props.children}
      {props.hint ? <small>{props.hint}</small> : null}
    </div>
  );
}

const HEX_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

// Native <input type="color"> has no way to type/paste a hex value directly ,
// pairs it with a text input kept in sync both ways, so the text field always
// reflects the live color (not some unrelated default) and only pushes
// upstream once the typed value is a valid hex, so a half-typed value doesn't
// blank out the swatch.
export function ColorField(props: {
  label: string;
  htmlFor: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  return (
    <div className="field">
      <label htmlFor={props.htmlFor}>{props.label}</label>
      <div className="color-field">
        <input
          id={props.htmlFor}
          type="color"
          value={props.value}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setText(next);
            props.onChange(next);
          }}
        />
        <input
          type="text"
          className="color-field__hex"
          value={text}
          spellCheck={false}
          maxLength={7}
          aria-label={`${props.label} hex value`}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setText(next);
            if (HEX_PATTERN.test(next)) props.onChange(next);
          }}
        />
      </div>
    </div>
  );
}

export function Callout(props: {
  title: string;
  children: ReactNode;
  tone?: "info" | "warning" | "danger";
  compact?: boolean;
}) {
  return (
    <aside
      className={`callout callout--${props.tone ?? "info"}${props.compact ? " callout--compact" : ""}`}
      role="note"
    >
      <strong>{props.title}</strong>
      <div>{props.children}</div>
    </aside>
  );
}
