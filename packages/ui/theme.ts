// Spec: knowledge/components/ui-package.md
/**
 * Light/dark theme, shared by every app.
 *
 * THEME_SCRIPT is inlined in each app's <head> so the theme is set before
 * first paint (no light flash on a dark visit). It stores the choice per
 * browser (light, dark, or auto for the system's), falls back to the theme the
 * app names for a new visitor, else to the system preference, and handles
 * every [data-theme-toggle] (a two-way switch) and [data-theme-cycle] (light,
 * dark and auto in turn) by event delegation: no island, so the same control
 * works in server-rendered headers and inside islands alike. Islands that must
 * react (a Drop-in restyled for dark) listen for THEME_CHANGE_EVENT.
 */

export type Theme = "light" | "dark";
/** What the reader chose: a theme, or "auto" to follow the system. */
export type ThemeMode = Theme | "auto";

export const THEME_STORAGE_KEY = "playground-theme";
export const THEME_CHANGE_EVENT = "playground-themechange";

const THEME_COLOR = { light: "#ffffff", dark: "#0c0e12" };

/** The cycle button's order, and what it says in each mode. */
const MODE_NEXT: Record<ThemeMode, ThemeMode> = { auto: "light", light: "dark", dark: "auto" };
const MODE_LABEL: Record<ThemeMode, string> = {
  auto: "Auto theme",
  light: "Light theme",
  dark: "Dark theme",
};

/** The inline script. `first` is the theme a visitor with no stored choice gets, whatever the
 *  system prefers (adyen-digital opens dark, owner, 2026-11-29); without it such a visitor is on
 *  auto. Only the two theme names ever reach the script. */
export function themeScript(first?: Theme): string {
  const start: ThemeMode = first === "dark" || first === "light" ? first : "auto";
  return `(function () {
  var root = document.documentElement;
  var NEXT = ${JSON.stringify(MODE_NEXT)};
  var LABEL = ${JSON.stringify(MODE_LABEL)};
  function stored() {
    try { return localStorage.getItem("${THEME_STORAGE_KEY}"); } catch (error) { return null; }
  }
  function system() {
    return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  var saved = stored();
  // Kept here as well as in storage: a browser that refuses storage still cycles.
  var mode = saved === "dark" || saved === "light" || saved === "auto" ? saved : "${start}";
  function apply(chosen) {
    mode = chosen;
    var theme = chosen === "auto" ? system() : chosen;
    root.setAttribute("data-theme", theme);
    root.setAttribute("data-theme-mode", chosen);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "${THEME_COLOR.dark}" : "${THEME_COLOR.light}");
    var toggles = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < toggles.length; i++) {
      toggles[i].setAttribute("aria-checked", theme === "dark" ? "true" : "false");
    }
    var cycles = document.querySelectorAll("[data-theme-cycle]");
    for (var j = 0; j < cycles.length; j++) {
      cycles[j].setAttribute("aria-label", LABEL[chosen] + ". Switch to " + LABEL[NEXT[chosen]].toLowerCase());
      cycles[j].setAttribute("title", LABEL[chosen]);
    }
    return theme;
  }
  function announce(theme) {
    window.dispatchEvent(new CustomEvent("${THEME_CHANGE_EVENT}", { detail: theme }));
  }
  apply(mode);
  document.addEventListener("DOMContentLoaded", function () { apply(mode); });
  document.addEventListener("click", function (event) {
    var target = event.target && event.target.closest ? event.target : null;
    if (!target) return;
    var next = null;
    if (target.closest("[data-theme-cycle]")) next = NEXT[mode];
    else if (target.closest("[data-theme-toggle]")) next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    if (!next) return;
    try { localStorage.setItem("${THEME_STORAGE_KEY}", next); } catch (error) {}
    announce(apply(next));
  });
  if (window.matchMedia) {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
      if (mode === "auto") announce(apply("auto"));
    });
  }
})();`;
}

export const THEME_SCRIPT = themeScript();

/** The theme the page is showing; "light" during SSR. */
export function currentTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}
