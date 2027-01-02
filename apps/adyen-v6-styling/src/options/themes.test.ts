// Spec: knowledge/components/adyen-v6-styling.md
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CSS_TOKEN_SPECS } from "./css-tokens.ts";
import { THEME_PRESETS } from "./themes.ts";

/** WCAG 2.2 contrast of two #rrggbb colours. */
function contrast(one: string, other: string): number {
  const [light = 0, dark = 0] = [one, other]
    .map((hex) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5]
        .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

// Adyen's alerts set a tint and no text colour: they take the text colour of the box around them.
test("the preview gives the Drop-in the theme's text colour, which reads on every alert", () => {
  const css = readFileSync(join(import.meta.dir, "..", "styles", "preview.css"), "utf8");
  const host = css.match(/^\.styling-preview \.dropin-host \{([^}]*)\}/m)?.[1];
  expect(host).toContain("color: var(--adyen-sdk-color-label-primary, inherit);");
  const shipped = (token: string) => CSS_TOKEN_SPECS.find((spec) => spec.token === token)?.fallback;
  const unread = THEME_PRESETS.flatMap(({ id, tokens }) =>
    ["critical", "warning", "highlight", "success"]
      .filter((kind) => {
        const value = (token: string) => tokens[token] ?? shipped(token) ?? "";
        const tint = value(`color-background-${kind}-weak`);
        return !(contrast(value("color-label-primary"), tint) >= 4.5);
      })
      .map((kind) => `${id}: ${kind}`),
  );
  expect(unread).toEqual([]);
});
