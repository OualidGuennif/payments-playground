// Spec: knowledge/components/ui-package.md
// A server component on purpose: each app's root layout renders it in <head>, so the theme is set
// from the HTML before first paint and React never has to run it on the client.
import { THEME_SCRIPT, type Theme, themeScript } from "./theme.ts";

// The element's three possible texts, built once from this repository's constants. The component
// only chooses between them, so no value a caller passes can become script text, whatever its
// type says. CI's static scan (sast-scan in ci.yml) refuses a prop that flows into the element.
const DARK_FIRST = themeScript("dark");
const LIGHT_FIRST = themeScript("light");

/** Inline in every app's <head>, before any stylesheet paints. `first` is the theme a visitor
 *  with no stored choice gets; without it the system's preference decides. */
export function ThemeScript(props: { first?: Theme }) {
  let script = THEME_SCRIPT;
  if (props.first === "dark") script = DARK_FIRST;
  else if (props.first === "light") script = LIGHT_FIRST;
  // As a text child it would be HTML-escaped by the server renderer and stop being JavaScript.
  // biome-ignore lint/security/noDangerouslySetInnerHtml: one of three constants built from this repository, never input.
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
