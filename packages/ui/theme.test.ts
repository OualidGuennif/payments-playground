// Spec: knowledge/components/ui-package.md
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeScript } from "./ThemeScript.tsx";
import { THEME_SCRIPT, type Theme, themeScript } from "./theme.ts";

type Listener = (event: { target: { closest: (selector: string) => unknown } }) => void;

/** Runs the inline script against a stand-in page, and gives the handles a test needs: what the
 *  page shows, what is stored, a click on a control, and a change of the system's preference. */
function open(
  script: string,
  page: { stored?: string; systemDark?: boolean; storageRefused?: boolean } = {},
) {
  const attributes = new Map<string, string>();
  const button = new Map<string, string>();
  const store = new Map<string, string>();
  if (page.stored) store.set("playground-theme", page.stored);
  let systemDark = page.systemDark === true;
  let onClick: Listener = () => {};
  let onSystemChange = () => {};
  const announced: string[] = [];

  const document = {
    documentElement: {
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      getAttribute: (name: string) => attributes.get(name) ?? null,
    },
    querySelector: () => null,
    querySelectorAll: (selector: string) =>
      selector === "[data-theme-cycle]"
        ? [{ setAttribute: (name: string, value: string) => button.set(name, value) }]
        : [],
    addEventListener: (type: string, listener: Listener) => {
      if (type === "click") onClick = listener;
    },
  };
  const matchMedia = () => ({
    get matches() {
      return systemDark;
    },
    addEventListener: (_type: string, listener: () => void) => {
      onSystemChange = listener;
    },
  });
  const window = {
    matchMedia,
    dispatchEvent: (event: CustomEvent<string>) => announced.push(event.detail),
  };
  const refuse = () => {
    throw new Error("storage refused");
  };
  const localStorage = page.storageRefused
    ? { getItem: refuse, setItem: refuse }
    : {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      };
  // The script is this repository's own constant: running it is the only way to test what the
  // browser will run.
  new Function("document", "window", "matchMedia", "localStorage", script)(
    document,
    window,
    matchMedia,
    localStorage,
  );
  return {
    theme: () => attributes.get("data-theme"),
    mode: () => attributes.get("data-theme-mode"),
    saved: () => store.get("playground-theme"),
    label: () => button.get("aria-label"),
    announced,
    click: (control: string) =>
      onClick({ target: { closest: (selector: string) => (selector === control ? {} : null) } }),
    systemTurns: (dark: boolean) => {
      systemDark = dark;
      onSystemChange();
    },
  };
}

const CYCLE = "[data-theme-cycle]";
const TOGGLE = "[data-theme-toggle]";

describe("the theme script", () => {
  test("without a first theme a new visitor is on auto, and the page follows the system", () => {
    expect(themeScript()).toBe(THEME_SCRIPT);
    const page = open(THEME_SCRIPT, { systemDark: true });
    expect([page.theme(), page.mode()]).toEqual(["dark", "auto"]);
    page.systemTurns(false);
    expect(page.theme()).toBe("light");
    expect(page.announced).toEqual(["light"]);
  });

  test("a first theme is what a new visitor gets, whatever the system prefers", () => {
    const page = open(themeScript("dark"), { systemDark: false });
    expect([page.theme(), page.mode()]).toEqual(["dark", "dark"]);
    page.systemTurns(true);
    page.systemTurns(false);
    expect(page.theme()).toBe("dark");
    expect(page.announced).toEqual([]);
    expect(open(themeScript("light"), { systemDark: true }).theme()).toBe("light");
  });

  test("a stored choice wins over the first theme, auto included", () => {
    expect(open(themeScript("dark"), { stored: "light" }).theme()).toBe("light");
    expect(open(themeScript("light"), { stored: "dark" }).theme()).toBe("dark");
    const auto = open(themeScript("dark"), { stored: "auto", systemDark: false });
    expect([auto.theme(), auto.mode()]).toEqual(["light", "auto"]);
    // A stored value that is no mode is not a choice.
    expect(open(themeScript("dark"), { stored: "blue" }).mode()).toBe("dark");
  });

  test("the cycle button goes dark, auto, light and round again, and stores each", () => {
    const page = open(themeScript("dark"), { systemDark: false });
    expect(page.label()).toBe("Dark theme. Switch to auto theme");
    page.click(CYCLE);
    expect([page.mode(), page.theme(), page.saved()]).toEqual(["auto", "light", "auto"]);
    expect(page.label()).toBe("Auto theme. Switch to light theme");
    page.click(CYCLE);
    expect([page.mode(), page.theme(), page.saved()]).toEqual(["light", "light", "light"]);
    page.click(CYCLE);
    expect([page.mode(), page.theme(), page.saved()]).toEqual(["dark", "dark", "dark"]);
    expect(page.announced).toEqual(["light", "light", "dark"]);
  });

  test("the two-way switch stores the other theme, and a click elsewhere does nothing", () => {
    const page = open(THEME_SCRIPT, { systemDark: true });
    page.click("main");
    expect(page.saved()).toBeUndefined();
    page.click(TOGGLE);
    expect([page.mode(), page.theme(), page.saved()]).toEqual(["light", "light", "light"]);
    // A choice was made: the system no longer decides.
    page.systemTurns(true);
    expect(page.theme()).toBe("light");
  });

  test("a browser that refuses storage still cycles, for this page", () => {
    const page = open(themeScript("dark"), { storageRefused: true });
    expect(page.mode()).toBe("dark");
    page.click(CYCLE);
    page.click(CYCLE);
    expect([page.mode(), page.theme()]).toEqual(["light", "light"]);
  });

  test("only the two theme names reach the script's text", () => {
    expect(themeScript('");alert(1);//' as Theme)).toBe(THEME_SCRIPT);
  });

  test("the element holds one of three texts, whatever a caller passes", () => {
    const element = (first?: Theme) => renderToStaticMarkup(createElement(ThemeScript, { first }));
    expect(element()).toBe(`<script>${THEME_SCRIPT}</script>`);
    expect(element("dark")).toBe(`<script>${themeScript("dark")}</script>`);
    expect(element("light")).toBe(`<script>${themeScript("light")}</script>`);
    expect(element("</script><script>alert(1)//" as Theme)).toBe(
      `<script>${THEME_SCRIPT}</script>`,
    );
    expect(new Set([element(), element("dark"), element("light")]).size).toBe(3);
  });

  // An early warning, not the proof. What the element renders cannot tell a text chosen from
  // one built on the spot (themeScript narrows its argument either way), and the scan that can
  // tell runs only in CI. So this looks in the source, from the component's first line down, for
  // the two shapes that scan refused: a call to the text builder, and a call's result handed to
  // the element. A text built any other way passes here and is left to the scan. If a safe
  // rewrite ever trips this, the check is what changes.
  test("the component's source shows neither shape the scan refused", () => {
    const source = readFileSync(join(import.meta.dir, "ThemeScript.tsx"), "utf8");
    const start = source.indexOf("export function ThemeScript");
    expect(start).toBeGreaterThan(0);
    const component = source.slice(start);
    expect(component).toContain("__html:");
    expect(component).not.toMatch(/\bthemeScript\s*\(/);
    expect(component).not.toMatch(/__html:[^}]*[\w$\])]\s*\(/);
  });
});
