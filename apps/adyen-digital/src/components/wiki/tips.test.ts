// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import {
  allTipLinks,
  OWNER_NOTE,
  SECURITY_WATCH,
  TIP_LINK_HOSTS,
  TIPS,
  TIPS_TITLE,
  type TipBlock,
  tipNumber,
  titleText,
} from "./tips.ts";

const paragraphs = (body: readonly TipBlock[]) =>
  body.filter((block): block is string => typeof block === "string");

describe("the ten implementation tips", () => {
  test("there are ten, each with its own id, under the tab's name", () => {
    expect(TIPS.length).toBe(10);
    expect(TIPS_TITLE).toBe("Implementation tips");
    expect(new Set(TIPS.map((tip) => tip.id)).size).toBe(10);
    expect(tipNumber(0)).toBe("01");
    expect(tipNumber(9)).toBe("10");
  });

  test("a title is one short line, or four that flip in one line's room", () => {
    for (const tip of TIPS) {
      expect([1, 4].includes(tip.title.length), tip.id).toBe(true);
      for (const line of tip.title) {
        expect(line.trim(), tip.id).toBe(line);
        expect(line.length, tip.id).toBeGreaterThan(0);
        expect(line.length, tip.id).toBeLessThanOrEqual(32);
      }
    }
    // The flip's keyframes and delays in wiki-tips.css are cut for exactly four lines.
    expect(TIPS.filter((tip) => tip.title.length > 1).map((tip) => tip.id)).toEqual(["standard"]);
  });

  test("a title reads as one sentence to a screen reader", () => {
    expect(titleText(["Start on GitHub."])).toBe("Start on GitHub.");
    expect(titleText(["Mind your CSP.", "3DS will thank you."])).toBe(
      "Mind your CSP. 3DS will thank you.",
    );
    expect(titleText(["One API call", "One DOM element", "+200 payment methods"])).toBe(
      "One API call, One DOM element, +200 payment methods",
    );
  });

  // The owner's rule (2026-11-29): respect the reader, a tip is never a wall of text.
  // A third pass the same day: a title that says it all has nothing under it but its links.
  test("a tip says it in at most two short paragraphs, and gives at least one link", () => {
    for (const tip of TIPS) {
      const said = paragraphs(tip.body);
      expect(said.length, tip.id).toBeLessThanOrEqual(2);
      for (const paragraph of said) expect(paragraph.length, tip.id).toBeLessThanOrEqual(170);
      expect(tip.links.length, tip.id).toBeGreaterThan(0);
    }
    expect(TIPS.filter((tip) => paragraphs(tip.body).length === 0).map((tip) => tip.id)).toEqual([
      "github",
      "standard",
      "idempotency",
    ]);
  });

  test("every link is https and on a host the page is allowed to send a reader to", () => {
    const links = allTipLinks();
    expect(links.length).toBeGreaterThan(20);
    for (const link of links) {
      const url = new URL(link.href);
      expect(url.protocol, link.href).toBe("https:");
      expect(TIP_LINK_HOSTS.includes(url.hostname), link.href).toBe(true);
      expect(link.label.length, link.href).toBeGreaterThan(0);
    }
    // No host is listed for nothing.
    const used = new Set(links.map((link) => new URL(link.href).hostname));
    expect([...used].sort()).toEqual([...TIP_LINK_HOSTS].sort());
  });

  test("a live host is only ever text: no link points at one", () => {
    for (const link of allTipLinks()) {
      expect(/-live(?:[.-]|$)/.test(new URL(link.href).hostname), link.href).toBe(false);
    }
  });

  test("the CSP tip gives the four directives in a policy's own syntax", () => {
    const csp = TIPS.find((tip) => tip.id === "csp");
    const code = csp?.body.find(
      (block): block is { code: string[]; label: string } =>
        typeof block === "object" && "code" in block,
    );
    expect(code?.code).toEqual(["frame-src *;", "img-src *;", "connect-src *;", "form-action *;"]);
  });

  test("the regions tip lists five regions, and keeps Adyen Web's six hosts for who asks", () => {
    const tip = TIPS.find((entry) => entry.id === "regions");
    const regions = tip?.body.find(
      (block): block is { regions: { code: string; name: string }[] } =>
        typeof block === "object" && "regions" in block,
    );
    expect(regions?.regions.map((region) => region.code)).toEqual(["EU", "US", "NEA", "AU", "IN"]);
    expect(TIPS.filter((entry) => entry.more).map((entry) => entry.id)).toEqual(["regions"]);
    const table = tip?.more?.body.find(
      (
        block,
      ): block is {
        table: { caption: string; head: [string, string]; rows: [string, string][] };
      } => typeof block === "object" && "table" in block,
    );
    expect(table?.table.rows.length).toBe(6);
    for (const [, host] of table?.table.rows ?? []) {
      expect(host.startsWith("https://checkoutshopper-")).toBe(true);
      expect(host.endsWith(".cdn.adyen.com")).toBe(true);
    }
  });

  test("the note is signed, and its reading list has twelve sources, none twice", () => {
    expect(OWNER_NOTE.signature).toBe("@Oualid");
    expect(SECURITY_WATCH.length).toBe(12);
    expect(new Set(SECURITY_WATCH.map((source) => source.href)).size).toBe(12);
  });

  test("the note shows one link, to the examples; the security links wait behind a disclosure", () => {
    expect(new URL(OWNER_NOTE.examples.href).pathname).toBe("/adyen-examples");
    expect(OWNER_NOTE.beyond.links.map((link) => new URL(link.href).hostname)).toEqual([
      "top10.owasp.org",
      "api-security.owasp.org",
      "genai.owasp.org",
    ]);
  });

  test("two tips move as their titles say: webhooks levitates, MCP rises", () => {
    expect(TIPS.filter((tip) => tip.lift).map((tip) => [tip.id, tip.lift])).toEqual([
      ["webhooks", "levitates"],
      ["mcp", "rises"],
    ]);
    // The corner drawing floats beside the text of a card: only the levitating tip has one.
    expect(TIPS.filter((tip) => tip.mark).map((tip) => [tip.id, tip.mark])).toEqual([
      ["csp", "gap"],
      ["webhooks", "sage"],
    ]);
    // The terminal types its title as one line: only the agents' tip wears it.
    expect(TIPS.filter((tip) => tip.look).map((tip) => [tip.id, tip.title.length])).toEqual([
      ["mcp", 1],
    ]);
  });
});
