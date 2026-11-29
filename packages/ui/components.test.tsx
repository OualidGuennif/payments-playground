// Spec: knowledge/components/ui-package.md
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AppShell, type ShellLink } from "./components.tsx";

const NAV: readonly ShellLink[] = [
  { label: "Home", href: "/" },
  { label: "The Guide", href: "/wiki" },
  { label: "Styling & CSS", href: "https://styling.example.test" },
];

const shell = (currentPath: string, minimal = true) =>
  renderToStaticMarkup(
    <AppShell title="Playground" currentPath={currentPath} minimal={minimal} nav={NAV}>
      <p>page</p>
    </AppShell>,
  );

const count = (html: string, part: string) => html.split(part).length - 1;

describe("the shell", () => {
  test("renders the environment pill once, in the footer when the header is the capsule", () => {
    const minimal = shell("/");
    expect(count(minimal, 'class="env-pill"')).toBe(1);
    expect(minimal).toMatch(/<footer[^>]*>.*class="env-pill"[^>]*>Sandbox<\/span>/s);
    expect(count(shell("/", false), 'class="env-pill"')).toBe(1);
  });

  test("the capsule marks the section being read, in its row and in its phone menu", () => {
    const html = shell("/wiki");
    // Once in the row, once in the menu's sheet; the footer's own Wiki link is the third.
    expect(count(html, '<a href="/wiki" aria-current="page">The Guide</a>')).toBe(2);
    expect(html).not.toContain('<a href="/" aria-current="page">');
    expect(html).toContain('aria-label="Menu: The Guide"');
  });

  test("a page that is no section leaves the menu its plain name and marks nothing in it", () => {
    const html = shell("/settings");
    expect(html).toContain('<summary class="shell-dock__here" aria-label="Menu">Menu<svg');
    expect(html).toContain(
      'href="/settings" aria-label="Settings" title="Settings" aria-current="page"',
    );
    expect(html).not.toContain('aria-current="page">The Guide');
  });

  test("a section on another site opens a new tab, says so, and gives it no way back", () => {
    const html = shell("/");
    expect(
      count(
        html,
        '<a href="https://styling.example.test" target="_blank" rel="noopener noreferrer" aria-label="Styling &amp; CSS (new tab)">',
      ),
    ).toBe(2);
  });

  test("the capsule carries the three-mode theme button and one main element", () => {
    const html = shell("/");
    expect(count(html, "data-theme-cycle")).toBe(1);
    expect(html).not.toContain("data-theme-toggle");
    expect(count(html, "<main")).toBe(1);
  });
});
