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
} from "./tips.ts";

const paragraphs = (body: readonly TipBlock[]) =>
  body.filter((block): block is string => typeof block === "string");

describe("the ten implementation tips", () => {
  test("there are ten, as the tab says, each with its own id", () => {
    expect(TIPS.length).toBe(10);
    expect(TIPS_TITLE.startsWith("10 ")).toBe(true);
    expect(new Set(TIPS.map((tip) => tip.id)).size).toBe(10);
    expect(tipNumber(0)).toBe("01");
    expect(tipNumber(9)).toBe("10");
  });

  test("every tip is a short title, at least one paragraph and at least one link", () => {
    for (const tip of TIPS) {
      expect(tip.title.length, tip.id).toBeLessThanOrEqual(60);
      expect(tip.title.endsWith("."), tip.id).toBe(true);
      expect(paragraphs(tip.body).length, tip.id).toBeGreaterThan(0);
      expect(tip.links.length, tip.id).toBeGreaterThan(0);
    }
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

  test("the regions tip lists five regions and Adyen Web's six hosts", () => {
    const tip = TIPS.find((entry) => entry.id === "regions");
    const regions = tip?.body.find(
      (block): block is { regions: { code: string; name: string }[] } =>
        typeof block === "object" && "regions" in block,
    );
    expect(regions?.regions.map((region) => region.code)).toEqual(["EU", "US", "NEA", "AU", "IN"]);
    const table = tip?.body.find(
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

  test("one tip levitates: the one about webhooks", () => {
    expect(TIPS.filter((tip) => tip.levitates).map((tip) => tip.id)).toEqual(["webhooks"]);
  });
});
