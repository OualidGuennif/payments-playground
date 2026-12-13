// Spec: knowledge/components/adyen-agentic-commerce.md
// The store builds without @suite/platform, so its next.config.ts keeps its own copy of the
// headers; packages/platform/security.test.ts checks that copy against the platform's.
import { expect, test } from "bun:test";
import config from "../next.config";

test("every page asks for HTTPS for one year, without includeSubDomains or preload (AEI-18)", async () => {
  const rules = (await config.headers?.()) ?? [];
  const hsts = rules
    .filter((rule) => rule.source === "/:path*")
    .flatMap((rule) => rule.headers)
    .filter((header) => header.key.toLowerCase() === "strict-transport-security");
  expect(hsts).toEqual([{ key: "Strict-Transport-Security", value: "max-age=31536000" }]);
});
