// Spec: knowledge/components/adyen-digital.md
// Next applies next.config.ts headers() to API answers as well, over the route's own, and the last
// rule that sets a header wins. A feedback screenshot must keep its own policy (ADR-037).
import { expect, test } from "bun:test";
import { ATTACHMENT_POLICY, ATTACHMENT_SOURCE } from "@suite/platform/console-auth.ts";
import { SECURITY_HEADERS } from "@suite/platform/security.ts";
import config from "../../next.config.ts";

test("a screenshot's answer ends with its own Content-Security-Policy, not the pages' one", async () => {
  const rules = (await config.headers?.()) ?? [];
  const policy = (source: string) =>
    rules
      .filter((rule) => rule.source === source || rule.source === "/:path*")
      .flatMap((rule) => rule.headers)
      .filter((header) => header.key.toLowerCase() === "content-security-policy")
      .at(-1)?.value;
  expect(ATTACHMENT_SOURCE).toBe("/api/console/feedback/:id/attachments/:attachmentId");
  expect(policy(ATTACHMENT_SOURCE)).toBe(ATTACHMENT_POLICY);
  expect(ATTACHMENT_POLICY).toBe("default-src 'none'; sandbox");
  // Every other answer keeps the pages' policy.
  expect(policy("/sessions")).toBe(SECURITY_HEADERS["Content-Security-Policy"]);
});

test("every page and API answer asks for HTTPS for one year, nothing wider (AEI-18)", async () => {
  const rules = (await config.headers?.()) ?? [];
  const hsts = rules
    .filter((rule) => rule.source === "/:path*")
    .flatMap((rule) => rule.headers)
    .filter((header) => header.key.toLowerCase() === "strict-transport-security");
  expect(hsts).toEqual([{ key: "Strict-Transport-Security", value: "max-age=31536000" }]);
});
