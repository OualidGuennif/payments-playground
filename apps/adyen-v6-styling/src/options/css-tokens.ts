// The CSS custom properties adyen.css reads, and the stylesheet the panel exports.
import { ADYEN_WEB_VERSION, type ControlKind, type ControlSpec, FONT_WEIGHTS } from "./controls.ts";
import { applePayCssBlock, type WalletOptions } from "./wallets.ts";

export const CSS_TOKEN_GROUPS = [
  "Labels",
  "Surfaces",
  "Outlines & separators",
  "Radius & borders",
  "Focus & shadow",
  "Alerts",
  "Buttons",
  "Toggle",
  "Tooltip",
  "Spacing",
  "Typography",
  "Motion",
] as const;
export type CssTokenGroup = (typeof CSS_TOKEN_GROUPS)[number];

export interface CssTokenSpec extends ControlSpec {
  /** Without the --adyen-sdk- prefix. */
  token: string;
  label: string;
  group: CssTokenGroup;
  fallback: string;
}

/** Token name → the override the user typed. Absent/empty means "leave to Adyen". */
export type CssTokens = Record<string, string>;

type TokenEntry = [token: string, fallback: string, overrides?: Partial<CssTokenSpec>];

function humanize(name: string): string {
  const words = name.replace(/-/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One colour is a swatch, a single length is a slider, everything else is free text. */
function inferKind(fallback: string): ControlKind {
  if (/^(#[0-9a-f]{3,8}|rgba\([^()]*\))$/i.test(fallback)) return "color";
  if (/^-?\d*\.?\d+(px|rem|s)$/.test(fallback)) return "range";
  return "text";
}

function inferRange(fallback: string): Partial<ControlSpec> {
  const unit = fallback.replace(/^-?\d*\.?\d+/, "");
  if (unit === "rem") return { unit, min: 0.5, max: 3, step: 0.0625 };
  if (unit === "s") return { unit, min: 0, max: 1, step: 0.05 };
  return { unit: "px", min: 0, max: 64, step: 1 };
}

function tokenGroup(
  group: CssTokenGroup,
  labelPrefix: string,
  entries: TokenEntry[],
  shared: Partial<CssTokenSpec> = {},
): CssTokenSpec[] {
  return entries.map(([token, fallback, overrides]) => ({
    token,
    fallback,
    group,
    label: humanize(token.slice(labelPrefix.length)),
    kind: inferKind(fallback),
    ...inferRange(fallback),
    ...shared,
    ...overrides,
  }));
}

const WEIGHT_TOKEN: Partial<CssTokenSpec> = { kind: "select", options: FONT_WEIGHTS };

// Since 6.50.0 the two color-background-always-dark, the alert-, the button-tertiary- and the toggle-
// tokens are fallbacks: Adyen Web reads each one only where the core token it now prefers is unset.
export const CSS_TOKEN_SPECS: CssTokenSpec[] = [
  ...tokenGroup("Labels", "color-label-", [
    ["color-label-primary", "#111111"],
    ["color-label-primary-active", "rgba(17, 17, 17, 0.58)"],
    ["color-label-secondary", "rgba(17, 17, 17, 0.64)"],
    ["color-label-tertiary", "rgba(17, 17, 17, 0.64)"],
    ["color-label-disabled", "rgba(17, 17, 17, 0.38)"],
    ["color-label-highlight", "#111111"],
    ["color-label-critical", "#ce3401"],
    ["color-label-success", "#007f41"],
    ["color-label-on-color", "#ffffff"],
    ["color-label-on-background-highlight-weak", "#005ebd"],
    ["color-label-on-background-success-weak", "#006f38"],
  ]),
  ...tokenGroup("Surfaces", "color-background-", [
    ["color-background-primary", "#ffffff"],
    ["color-background-primary-hover", "#f6f5f4"],
    ["color-background-primary-active", "#efeeed"],
    ["color-background-secondary", "rgba(17, 17, 16, 0.04)"],
    ["color-background-secondary-hover", "rgba(17, 17, 16, 0.07)"],
    ["color-background-secondary-active", "rgba(17, 17, 16, 0.11)"],
    ["color-background-tertiary", "rgba(17, 17, 16, 0.07)"],
    ["color-background-tertiary-active", "rgba(17, 17, 16, 0.15)"],
    ["color-background-disabled", "rgba(17, 17, 16, 0.04)"],
    ["color-background-inverse-primary", "#111110"],
    ["color-background-inverse-primary-hover", "#30302f"],
    ["color-background-inverse-primary-active", "#3d3d3c"],
    ["color-background-always-dark", "#111110"],
    ["color-background-always-dark-active", "#3d3d3c"],
    ["color-background-critical-strong", "#dc3801"],
    ["color-background-critical-weak", "#ffeae3"],
    ["color-background-warning-weak", "#ffecd0"],
    ["color-background-highlight-weak", "#e3effb"],
    ["color-background-success-weak", "#cef6e2"],
  ]),
  ...tokenGroup("Outlines & separators", "color-", [
    ["color-outline-primary", "#e5e5e5"],
    ["color-outline-primary-hover", "#d5d5d5"],
    ["color-outline-primary-active", "#111111"],
    ["color-outline-secondary", "#d5d5d5"],
    ["color-outline-tertiary", "#8c8c8c"],
    ["color-outline-tertiary-hover", "#111111"],
    ["color-outline-tertiary-active", "#111111"],
    ["color-outline-critical", "#ce3401"],
    ["color-outline-disabled", "#dddddd"],
    ["color-separator-primary", "#e5e5e5"],
    ["color-separator-secondary", "#d5d5d5"],
  ]),
  ...tokenGroup(
    "Radius & borders",
    "border-",
    [
      ["border-radius-xs", "2px"],
      ["border-radius-s", "4px"],
      ["border-radius-m", "6px"],
      ["border-radius-l", "8px"],
      ["border-radius-xl", "12px"],
      ["border-width-s", "1px", { max: 12 }],
      ["border-width-l", "3px", { max: 12 }],
    ],
    { max: 32 },
  ),
  ...tokenGroup("Focus & shadow", "", [
    ["focus-ring-color", "rgba(15, 117, 220, 0.8)"],
    ["focus-ring-outline", "3px", { max: 12 }],
    ["focus-ring-spacer", "1px", { max: 12 }],
    ["shadow-low", "0 2px 4px rgba(17, 17, 17, 0.04), 0 1px 2px rgba(17, 17, 17, 0.02)"],
  ]),
  ...tokenGroup("Alerts", "alert-", [
    ["alert-critical-background-color", "#ffeae3"],
    ["alert-warning-background-color", "#ffecd0"],
    ["alert-success-background-color", "#cef6e2"],
    ["alert-highlight-background-color", "#e3effb"],
  ]),
  ...tokenGroup("Buttons", "button-", [
    ["button-tertiary-color", "#111111"],
    ["button-tertiary-active-color", "rgba(17, 17, 17, 0.58)"],
    ["button-icon-only-padding", "10px", { max: 32 }],
  ]),
  ...tokenGroup("Toggle", "toggle-", [
    ["toggle-track-background-color", "#ffffff"],
    ["toggle-track-border-radius", "12px", { max: 32 }],
    ["toggle-track-height", "20px"],
    ["toggle-track-hover-background-color", "#f6f5f4"],
    ["toggle-track-hover-border-color", "#111111"],
    ["toggle-track-active-background-color", "#efeeed"],
    ["toggle-track-active-border-color", "#111111"],
    ["toggle-track-disabled-background-color", "rgba(17, 17, 16, 0.04)"],
    ["toggle-track-disabled-border-color", "#dddddd"],
    ["toggle-track-toggled-background-color", "#111110"],
    ["toggle-track-toggled-padding", "2px"],
    ["toggle-track-toggled-hover-background-color", "#30302f"],
    ["toggle-track-toggled-active-background-color", "#3d3d3c"],
    ["toggle-track-toggled-disabled-background-color", "rgba(17, 17, 16, 0.15)"],
    ["toggle-handle-height", "12px"],
    ["toggle-handle-disabled-background-color", "rgba(17, 17, 17, 0.38)"],
    ["toggle-handle-toggled-color", "#111111"],
    ["toggle-handle-toggled-disabled-background-color", "rgba(17, 17, 16, 0.04)"],
    ["toggle-label-padding", "16px", { max: 48 }],
    ["toggle-description-color", "rgba(17, 17, 17, 0.64)"],
    ["toggle-description-padding", "4px", { max: 48 }],
  ]),
  ...tokenGroup("Tooltip", "tooltip-", [
    ["tooltip-background-color", "#111110"],
    ["tooltip-color", "#ffffff"],
    ["tooltip-border-radius", "4px", { max: 32 }],
    ["tooltip-padding", "4px 8px"],
    ["tooltip-z-index", "5"],
  ]),
  ...tokenGroup(
    "Spacing",
    "",
    [
      ["spacer-000", "0"],
      ["spacer-010", "2px"],
      ["spacer-020", "4px"],
      ["spacer-030", "6px"],
      ["spacer-040", "8px"],
      ["spacer-050", "10px"],
      ["spacer-060", "12px"],
      ["spacer-070", "16px"],
      ["spacer-080", "20px"],
      ["spacer-090", "24px"],
      ["spacer-100", "32px"],
      ["spacer-110", "40px"],
      ["spacer-120", "48px"],
      ["spacer-130", "56px"],
      ["spacer-140", "64px"],
    ],
    { kind: "range", unit: "px", min: 0, max: 96, step: 1 },
  ),
  ...tokenGroup("Typography", "text-", [
    ["text-body-font-size", "0.875rem"],
    ["text-body-font-weight", "400", WEIGHT_TOKEN],
    ["text-body-line-height", "20px", { max: 60 }],
    ["text-body-wide-line-height", "24px", { max: 60 }],
    ["text-body-stronger-font-weight", "500", WEIGHT_TOKEN],
    ["text-body-strongest-font-weight", "700", WEIGHT_TOKEN],
    ["text-caption-font-size", "0.75rem"],
    ["text-caption-font-weight", "400", WEIGHT_TOKEN],
    ["text-caption-line-height", "18px", { max: 60 }],
    ["text-caption-stronger-font-weight", "500", WEIGHT_TOKEN],
    ["text-subtitle-font-size", "1rem"],
    ["text-subtitle-font-weight", "400", WEIGHT_TOKEN],
    ["text-subtitle-line-height", "26px", { max: 60 }],
    ["text-subtitle-stronger-font-weight", "500", WEIGHT_TOKEN],
    ["text-title-font-size", "1rem"],
    ["text-title-font-weight", "700", WEIGHT_TOKEN],
    ["text-title-line-height", "26px", { max: 60 }],
    ["text-title-m-font-size", "1.25rem", { label: "Title M font size" }],
    ["text-title-m-font-weight", "700", { ...WEIGHT_TOKEN, label: "Title M font weight" }],
    ["text-title-m-line-height", "30px", { label: "Title M line height", max: 60 }],
    ["text-title-l-font-size", "1.5rem", { label: "Title L font size" }],
    ["text-title-l-font-weight", "700", { ...WEIGHT_TOKEN, label: "Title L font weight" }],
    ["text-title-l-line-height", "34px", { label: "Title L line height", max: 60 }],
  ]),
  ...tokenGroup("Motion", "animation-", [
    ["animation-duration-fast", "0.1s"],
    ["animation-duration-moderate", "0.15s"],
    ["animation-duration-slow", "0.25s"],
    ["animation-easing-standard", "cubic-bezier(0.2, 0, 0.4, 0.9)"],
    ["animation-easing-linear", "linear"],
  ]),
];

export function cssTokenSpec(token: string): CssTokenSpec {
  const spec = CSS_TOKEN_SPECS.find((entry) => entry.token === token);
  if (!spec) throw new Error(`Unknown Adyen CSS token: ${token}`);
  return spec;
}

export function cssTokenSetCount(tokens: CssTokens, group?: CssTokenGroup) {
  return CSS_TOKEN_SPECS.filter((spec) => !group || spec.group === group).filter(
    (spec) => tokens[spec.token],
  ).length;
}

/**
 * The saved overrides this Adyen Web does not read: a theme saved under another version comes back
 * whole, and a token that version dropped would otherwise vanish without a word. Read off the
 * catalogue, so the next SDK upgrade needs no list of retired names.
 */
export function unreadCssTokens(tokens: CssTokens): [token: string, value: string][] {
  const read = new Set(CSS_TOKEN_SPECS.map((spec) => spec.token));
  return Object.entries(tokens).filter(([token, value]) => value && !read.has(token));
}

/**
 * Rules that have no design token behind them, so they have to be written as
 * plain CSS against Adyen's class names. Those class names are internal and
 * can change on any SDK upgrade, unlike the tokens above.
 */
export interface CssRules {
  payButtonBackground: string;
  payButtonColor: string;
  methodSpacing: string;
  uppercaseButton: boolean;
  compactMethods: boolean;
}

export const DEFAULT_CSS_RULES: CssRules = {
  payButtonBackground: "",
  payButtonColor: "",
  methodSpacing: "",
  uppercaseButton: false,
  compactMethods: false,
};

export const CSS_RULE_SPECS: {
  key: "payButtonBackground" | "payButtonColor" | "methodSpacing";
  label: string;
  spec: ControlSpec;
  hint?: string;
}[] = [
  {
    key: "payButtonBackground",
    label: "Pay button background",
    spec: { kind: "color", fallback: "#111110" },
    hint: "Prefer the token: color-background-inverse-primary.",
  },
  {
    key: "payButtonColor",
    label: "Pay button label",
    spec: { kind: "color", fallback: "#ffffff" },
    hint: "Prefer the token: color-label-on-color.",
  },
  {
    key: "methodSpacing",
    label: "Space between methods",
    spec: { kind: "range", fallback: "0px", unit: "px", min: 0, max: 32, step: 1 },
  },
];

export function cssRuleSetCount(rules: CssRules) {
  return (
    CSS_RULE_SPECS.filter(({ key }) => rules[key]).length +
    (rules.uppercaseButton ? 1 : 0) +
    (rules.compactMethods ? 1 : 0)
  );
}

const NOTHING_SET = "/* Nothing overridden yet, the Drop-in runs Adyen's own values. */";

const CSS_HEADER = `/* Adyen Web ${ADYEN_WEB_VERSION}, TEST playground overrides.
 * Import after @adyen/adyen-web/styles/adyen.css.
 */
`;

/** The unread overrides as a comment. Values are free text: none may close the comment early. */
function unreadComment(tokens: CssTokens): string {
  const lines = unreadCssTokens(tokens).map(([token, value]) =>
    `  --adyen-sdk-${token}: ${value}`.replaceAll("*/", "* /"),
  );
  if (lines.length === 0) return "";
  const title = `Saved settings with no effect in Adyen Web ${ADYEN_WEB_VERSION}:`;
  return `\n/* ${title}\n${lines.join("\n")}\n */\n`;
}

export function cssText(tokens: CssTokens, rules: CssRules, wallets?: WalletOptions): string {
  const blocks: string[] = [];
  const overrides = CSS_TOKEN_SPECS.filter((spec) => tokens[spec.token]).map(
    (spec) => `  --adyen-sdk-${spec.token}: ${tokens[spec.token]};`,
  );
  if (overrides.length > 0) blocks.push(`.adyen-checkout {\n${overrides.join("\n")}\n}`);
  const applePay = wallets ? applePayCssBlock(wallets) : null;
  if (applePay) blocks.push(applePay);

  const button = [
    rules.payButtonBackground ? `  background: ${rules.payButtonBackground};` : "",
    rules.payButtonColor ? `  color: ${rules.payButtonColor};` : "",
    rules.uppercaseButton ? "  text-transform: uppercase;" : "",
  ].filter(Boolean);
  if (button.length > 0) {
    blocks.push(`.adyen-checkout__button--pay {\n${button.join("\n")}\n}`);
  }
  if (rules.methodSpacing) {
    blocks.push(`.adyen-checkout__payment-method {\n  margin-bottom: ${rules.methodSpacing};\n}`);
  }
  if (rules.compactMethods) {
    blocks.push(".adyen-checkout__payment-method__header {\n  padding-block: 8px;\n}");
  }
  const body = blocks.length === 0 ? NOTHING_SET : blocks.join("\n\n");
  return `${CSS_HEADER}\n${body}\n${unreadComment(tokens)}`;
}

/**
 * The same overrides as inline custom properties, so the page around the
 * Drop-in (its own background, card radius) follows the theme too.
 */
// Keyed on `--${string}` rather than string so the result stays assignable to
// the JSX style prop, which only tolerates custom properties as extra keys.
export function cssPreviewVariables(tokens: CssTokens): Record<`--${string}`, string> {
  const variables: Record<`--${string}`, string> = {};
  for (const spec of CSS_TOKEN_SPECS) {
    if (tokens[spec.token]) variables[`--adyen-sdk-${spec.token}`] = tokens[spec.token];
  }
  return variables;
}
