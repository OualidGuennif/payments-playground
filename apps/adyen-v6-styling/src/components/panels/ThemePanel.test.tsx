// Spec: knowledge/components/adyen-v6-styling.md
import { expect, test } from "bun:test";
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

test("a theme Adyen Web reads whole shows no notice", () => {
  expect(panel({ "border-radius-s": "4px" })).not.toContain("have no effect");
});
