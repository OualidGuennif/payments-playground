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
import { CSS_TOKEN_SPECS } from "./css-tokens.ts";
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
