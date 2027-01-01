// Spec: knowledge/components/adyen-v6-styling.md
import { expect, test } from "bun:test";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ADYEN_WEB_VERSION } from "../../options/controls.ts";
import { type CssTokens, cssTokenSetCount, DEFAULT_CSS_RULES } from "../../options/css-tokens.ts";
import { ThemePanel } from "./ThemePanel.tsx";

const nothing = () => undefined;
const panel = (cssTokens: CssTokens) =>
  renderToStaticMarkup(
    <ThemePanel
      cssTokens={cssTokens}
      cssRules={DEFAULT_CSS_RULES}
      tokenOverrides={cssTokenSetCount(cssTokens)}
      generatedCss=""
      updateToken={nothing}
      updateRule={nothing}
      setCssTokens={nothing}
      setCssRules={nothing}
      groupOpen={() => false}
      setGroupOpen={nothing}
    />,
  ).replaceAll("<!-- -->", "");

test("saved settings Adyen Web does not read are named with their value, and can be removed", () => {
  const html = panel({ "border-radius-s": "4px", "toggle-track-border": "1px solid #59616f" });
  expect(html).toContain(`have no effect in Adyen Web ${ADYEN_WEB_VERSION}`);
  expect(html).toContain("--adyen-sdk-toggle-track-border: 1px solid #59616f");
  expect(html).toContain("Remove these settings");
  expect(html).toContain("Clear 1<");
});

type Props = { children?: ReactNode; onClick?: () => void };
const elements = (node: ReactNode): ReactElement<Props>[] =>
  Children.toArray(node).flatMap((child) =>
    isValidElement<Props>(child) ? [child, ...elements(child.props.children)] : [],
  );

test("Remove these settings drops what has no effect and keeps the rest", () => {
  const kept = { "border-radius-s": "4px", "color-label-primary": "#eef1f6" };
  const cssTokens = { ...kept, "toggle-track-border": "1px solid #59616f" };
  const saved: CssTokens[] = [];
  const shown = ThemePanel({
    cssTokens,
    cssRules: DEFAULT_CSS_RULES,
    tokenOverrides: cssTokenSetCount(cssTokens),
    generatedCss: "",
    updateToken: nothing,
    updateRule: nothing,
    setCssTokens: (tokens) => saved.push(tokens),
    setCssRules: nothing,
    groupOpen: () => false,
    setGroupOpen: nothing,
  });
  const remove = elements(shown).filter(
    ({ type, props }) => type === "button" && props.children === "Remove these settings",
  );
  expect(remove).toHaveLength(1);
  remove[0]?.props.onClick?.();
  expect(saved).toEqual([kept]);
});

test("a theme Adyen Web reads whole shows no notice", () => {
  expect(panel({ "border-radius-s": "4px" })).not.toContain("have no effect");
});
