import { test } from "bun:test";
/**
 * The panel claims to expose "every custom property Adyen Web actually reads".
 * Merchants copy the output straight into their own stylesheet, so a token
 * that no longer exists, or one that quietly appeared in a new SDK, is a
 * broken promise, not a cosmetic slip.
 *
 * These read the real adyen.css for the pinned version and fail on drift, so
 * an SDK bump has to be looked at rather than merged on green.
 */
import { assertEquals } from "../../../../tools/testing/assert.ts";
import { ADYEN_CSS_URL, ADYEN_WEB_VERSION, swatchColor } from "./controls.ts";
import {
  CSS_TOKEN_SPECS,
  cssPreviewVariables,
  cssText,
  cssTokenSetCount,
  DEFAULT_CSS_RULES,
  unreadCssTokens,
} from "./css-tokens.ts";
import { THEME_PRESETS } from "./themes.ts";

/** Minified CSS drops leading zeroes and spaces; those are the same value. */
function normalise(value: string): string {
  return value
    .replace(/\s+/g, "")
    .replace(/(^|[^\d])0\./g, "$1.")
    .toLowerCase();
}

async function adyenStylesheet(): Promise<string> {
  const response = await fetch(ADYEN_CSS_URL);
  if (!response.ok) throw new Error(`${ADYEN_CSS_URL} -> ${response.status}`);
  return await response.text();
}

/** The text between the parenthesis that opens at `open` and the one that closes it. */
function enclosed(css: string, open: number): string {
  let depth = 0;
  for (let at = open; at < css.length; at++) {
    if (css[at] === "(") depth++;
    else if (css[at] === ")" && --depth === 0) return css.slice(open + 1, at);
  }
  throw new Error(`Unclosed parenthesis: ${css.slice(open, open + 80)}`);
}

const TOKEN = /^\s*--adyen-sdk-([a-z0-9-]+)\s*(?:,([\s\S]*))?$/;

/** What is left once every token is unset: var(--a,var(--b,#fff)) ends at #fff, for --a and --b. */
function lastFallback(fallback: string): string {
  if (!fallback.startsWith("var(")) return fallback;
  const inner = enclosed(fallback, 3).match(TOKEN);
  return inner?.[2] ? lastFallback(inner[2].trim()) : "";
}

/** token name -> the defaults adyen.css ends at for it, tokens nested in a fallback included. */
function tokensIn(css: string): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const use of css.matchAll(/var\(/g)) {
    const token = enclosed(css, use.index + 3).match(TOKEN);
    if (!token) continue;
    const [, name, fallback] = token;
    const defaults = found.get(name) ?? new Set();
    found.set(name, defaults);
    const last = lastFallback(fallback?.trim() ?? "");
    if (last) defaults.add(last);
  }
  return found;
}

test("the audit sees a token nested in another's fallback, and its default", () => {
  const css =
    ".a{background:var(--adyen-sdk-a,var(--adyen-sdk-b,rgba(0,0,0,.1)));color:var(--adyen-sdk-c)}" +
    ".d{border:var(--adyen-sdk-d,1px) solid var(--adyen-sdk-e,var(--adyen-sdk-f,#fff))}";
  assertEquals(
    [...tokensIn(css)].map(([name, defaults]) => [name, ...defaults]),
    [
      ["a", "rgba(0,0,0,.1)"],
      ["b", "rgba(0,0,0,.1)"],
      ["c"],
      ["d", "1px"],
      ["e", "#fff"],
      ["f", "#fff"],
    ],
  );
});

test("the colour picker shows a translucent colour as it looks on a white page", () => {
  assertEquals(swatchColor("rgba(17, 17, 17, 0.64)"), "#676767");
  assertEquals(swatchColor("rgba(17, 17, 16, 0.04)"), "#f5f5f5");
  assertEquals(swatchColor("#16191f"), "#16191f");
  const unusable = CSS_TOKEN_SPECS.filter((spec) => spec.kind === "color")
    .map((spec) => swatchColor(spec.fallback))
    .filter((swatch) => !/^#[0-9a-f]{6}$/.test(swatch));
  assertEquals(unusable, [], "a colour input shows these as black");
});

test(`adyen.css ${ADYEN_WEB_VERSION}: every exposed token exists`, async () => {
  const real = tokensIn(await adyenStylesheet());
  const exposed = CSS_TOKEN_SPECS.map((spec) => spec.token);
  const doesNothing = exposed.filter((token) => !real.has(token));
  assertEquals(doesNothing, [], "these tokens are offered but Adyen Web never reads them");
});

test(`adyen.css ${ADYEN_WEB_VERSION}: no token is left unexposed`, async () => {
  const real = [...tokensIn(await adyenStylesheet()).keys()];
  const exposed = new Set(CSS_TOKEN_SPECS.map((spec) => spec.token));
  const undocumented = real.filter((token) => !exposed.has(token)).sort();
  assertEquals(undocumented, [], "Adyen Web reads these but the panel doesn't offer them");
});

test(`adyen.css ${ADYEN_WEB_VERSION}: shown defaults match the stylesheet`, async () => {
  const real = tokensIn(await adyenStylesheet());
  const wrong = CSS_TOKEN_SPECS.filter((spec) => {
    const fallbacks = real.get(spec.token);
    // Some tokens are only ever used without a fallback; nothing to check.
    if (!fallbacks || fallbacks.size === 0) return false;
    return ![...fallbacks].some((value) => normalise(value) === normalise(spec.fallback));
  }).map((spec) => `${spec.token}: panel says ${spec.fallback}`);
  assertEquals(wrong, [], "the panel would show a merchant the wrong Adyen default");
});

test("a theme preset sets no token the panel does not know", () => {
  // The export writes known tokens only: a name Adyen dropped would leave a theme without a word.
  const known = new Set(CSS_TOKEN_SPECS.map((spec) => spec.token));
  const unknown = THEME_PRESETS.flatMap((preset) =>
    Object.keys(preset.tokens)
      .filter((token) => !known.has(token))
      .map((token) => `${preset.id}: ${token}`),
  );
  assertEquals(unknown, []);
});

// The "Dark" preset as v0.35.11 saved it, on Adyen Web 6.48.1.
const DARK_6_48_1 = {
  "color-background-primary": "#16191f",
  "color-background-primary-hover": "#1d2128",
  "color-background-secondary": "#1b1f26",
  "color-background-secondary-hover": "#242932",
  "color-background-secondary-active": "#2b313b",
  "color-background-tertiary": "#242932",
  "color-background-quaternary": "#39404c",
  "color-background-disabled": "#1b1f26",
  "color-background-inverse-primary": "#eef1f6",
  "color-background-highlight-weak": "#212c3c",
  "color-background-success-weak": "#153128",
  "color-background-always-dark": "#eef1f6",
  "color-background-inverse-primary-hover": "#ffffff",
  "color-background-always-dark-active": "#ffffff",
  "color-label-on-color": "#0b0d11",
  "color-label-primary": "#eef1f6",
  "color-label-secondary": "#a3acba",
  "color-label-tertiary": "#7b8493",
  "color-label-disabled": "#59616f",
  "color-label-highlight": "#6ea8ff",
  "color-label-critical": "#ff7b88",
  "color-label-success": "#4ade80",
  "color-label-on-background-highlight-weak": "#9cc4ff",
  "color-label-on-background-success-weak": "#4ade80",
  "color-outline-primary": "#39404c",
  "color-outline-primary-hover": "#59616f",
  "color-outline-primary-active": "#eef1f6",
  "color-outline-secondary": "#39404c",
  "color-outline-tertiary": "#59616f",
  "color-outline-tertiary-hover": "#eef1f6",
  "color-outline-tertiary-active": "#eef1f6",
  "color-outline-critical": "#ff7b88",
  "color-outline-disabled": "#272c35",
  "color-separator-primary": "#272c35",
  "color-separator-secondary": "#39404c",
  "focus-ring-color": "rgba(110, 168, 255, 0.6)",
  "alert-critical-background-color": "#34262d",
  "alert-warning-background-color": "#332d26",
  "alert-success-background-color": "#153128",
  "alert-highlight-background-color": "#212c3c",
  "button-tertiary-color": "#eef1f6",
  "toggle-track-background-color": "#1b1f26",
  "toggle-track-border": "1px solid #59616f",
  "toggle-track-hover-background-color": "#242932",
  "toggle-track-active-background-color": "#2b313b",
  "toggle-track-active-border-color": "#eef1f6",
};
const DROPPED_BY_6_50_0 = ["color-background-quaternary", "toggle-track-border"];

/** The stylesheet without its comments, and its comments alone. */
const declared = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const commented = (css: string) => (css.match(/\/\*[\s\S]*?\*\//g) ?? []).join("\n");

test("a theme saved under 6.48.1 keeps every setting still read, and names the others", () => {
  const css = cssText(DARK_6_48_1, DEFAULT_CSS_RULES);
  const unread = Object.entries(DARK_6_48_1).filter(([token]) => DROPPED_BY_6_50_0.includes(token));
  assertEquals(unreadCssTokens(DARK_6_48_1), unread);
  assertEquals(unread.length, 2);
  for (const [token, value] of Object.entries(DARK_6_48_1)) {
    const line = `--adyen-sdk-${token}: ${value}`;
    const dropped = DROPPED_BY_6_50_0.includes(token);
    assertEquals(declared(css).includes(`${line};`), !dropped, `declared: ${token}`);
    assertEquals(commented(css).includes(line), dropped, `named in the comment: ${token}`);
  }
  const read = Object.keys(DARK_6_48_1).length - 2;
  assertEquals(cssTokenSetCount(DARK_6_48_1), read);
  assertEquals(Object.keys(cssPreviewVariables(DARK_6_48_1)).length, read);
});

test("a saved setting that was cleared, or a theme with none, adds no comment", () => {
  assertEquals(unreadCssTokens({ "toggle-track-border": "", "border-radius-s": "4px" }), []);
  assertEquals(
    cssText({ "toggle-track-border": "" }, DEFAULT_CSS_RULES),
    cssText({}, DEFAULT_CSS_RULES),
  );
});

test("a saved value holding */ does not close the comment that names it", () => {
  const css = cssText(
    { "toggle-track-border": "1px */ body { display: none } /* **//" },
    DEFAULT_CSS_RULES,
  );
  assertEquals(declared(css).trim(), "");
  assertEquals(commented(css).includes("body { display: none }"), true);
});
