// Spec: knowledge/components/agentic-storefront.md
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(import.meta.dir, "..", "app", "globals.css"), "utf8").replace(
  /\s+/g,
  " ",
);
/** What the first block that opens with `selector` gives the property. */
const given = (selector: string, property: string) =>
  css
    .slice(css.indexOf(`${selector} {`))
    .match(/\{([^}]*)\}/)?.[1]
    ?.match(new RegExp(`(?:^|\\s)${property}: ([^;]+);`))?.[1];

// Adyen draws the lock white for its dark pay button; the store's is light in the dark theme.
test("the pay button's lock turns black in the dark theme, chosen or the system's", () => {
  expect(given(":root", "--pay-lock-filter")).toBe("none");
  expect(given(':root[data-theme="dark"]', "--pay-lock-filter")).toBe("brightness(0)");
  expect(given(':root:not([data-theme="light"])', "--pay-lock-filter")).toBe("brightness(0)");
  // A secondary pay button keeps the card's own background, where the white lock is right.
  const primary = ".adyen-checkout__button--pay:not(.adyen-checkout__button--secondary)";
  const lock = `.dropin-surface ${primary} .adyen-checkout__button__icon[src*="lock"]`;
  expect(given(lock, "filter")).toBe("var(--pay-lock-filter)");
});
