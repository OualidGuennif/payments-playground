// Spec: knowledge/components/adyen-v6-styling.md
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import Disclaimer from "./disclaimer/page.tsx";

// The season's ambience loops for longer than five seconds, so the reader needs a way to stop it
// on the page where it plays (UI policy, motion; ADR-029). A file under src/app that mounts the
// layer therefore mounts the switch too, and the root layout mounts neither: it also wraps
// routes that have no footer to carry a switch, the 404 for one.
const LAYER = "<SeasonalAmbience />";
const SWITCH = "<AmbienceToggle />";

function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return entry.name.endsWith(".tsx") && !entry.name.endsWith(".test.tsx") ? [path] : [];
  });
}

const files = routeFiles(import.meta.dir).map((path) => ({
  path,
  source: readFileSync(path, "utf8"),
}));

test("a route file that mounts the ambience mounts its switch", () => {
  const withLayer = files.filter((file) => file.source.includes(LAYER));
  expect(withLayer.map((file) => file.path).sort()).toEqual(
    files
      .filter((file) => file.path.endsWith("page.tsx"))
      .map((file) => file.path)
      .sort(),
  );
  expect(withLayer.filter((file) => !file.source.includes(SWITCH))).toEqual([]);
});

test("the root layout leaves the ambience to the pages", () => {
  const layout = files.find((file) => file.path === join(import.meta.dir, "layout.tsx"));
  expect(layout?.source.includes("SeasonalAmbience")).toBe(false);
});

test("the disclaimer page renders the switch once, in its footer", () => {
  const html = renderToStaticMarkup(<Disclaimer />);
  expect(html.split('class="ambience-toggle"').length - 1).toBe(1);
  expect(html).toMatch(/<footer[^>]*>.*class="ambience-toggle"[^>]*>Hide ambience<\/button>/s);
});
