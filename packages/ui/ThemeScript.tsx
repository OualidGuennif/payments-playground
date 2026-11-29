// Spec: knowledge/components/ui-package.md
// A server component on purpose: each app's root layout renders it in <head>, so the theme is set
// from the HTML before first paint and React never has to run it on the client.
import { type Theme, themeScript } from "./theme.ts";

/** Inline in every app's <head>, before any stylesheet paints. `first` is the theme a visitor
 *  with no stored choice gets; without it the system's preference decides. */
export function ThemeScript(props: { first?: Theme }) {
  // A constant written in this repo, never user input. As a text child it
  // would be HTML-escaped by the server renderer and stop being JavaScript.
  // biome-ignore lint/security/noDangerouslySetInnerHtml: themeScript builds a constant from this repository and one of two theme names, never input.
  return <script dangerouslySetInnerHTML={{ __html: themeScript(props.first) }} />;
}
