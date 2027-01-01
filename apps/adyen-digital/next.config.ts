// Spec: knowledge/components/adyen-digital.md
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import {
  ATTACHMENT_POLICY,
  ATTACHMENT_SOURCE,
  CONSOLE_HEADERS,
} from "@suite/platform/console-auth.ts";
import { SECURITY_HEADERS } from "@suite/platform/security.ts";

// The workspace root: the shared packages and the one hoisted node_modules live there.
const root = fileURLToPath(new URL("../..", import.meta.url));

const config: NextConfig = {
  // The Docker image runs the self-contained server, not the whole node_modules tree.
  output: "standalone",
  outputFileTracingRoot: root,
  // The database path is built from process.cwd(), which makes the tracer copy the local data
  // folder; TEST orders and env files never belong in a build output (ADR-009).
  outputFileTracingExcludes: { "*": ["**/data/**", "**/*.sqlite*", "**/.env*"] },
  turbopack: { root },
  // Local PUBLIC_ORIGIN is 127.0.0.1, which Next's dev server otherwise treats as cross-origin.
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  // No page uses next/image, so the server answers 404 at /_next/image instead of resizing images.
  images: { unoptimized: true },
  // Off, as the Preact islands effectively were: Strict Mode runs each mount effect twice in dev,
  // and these effects call Adyen (a /sessions order, a single-use redirectResult) more than once.
  reactStrictMode: false,
  // Next otherwise writes an AGENTS.md here (its rules since 16.4, its upgrade reminders since
  // 16.5); agent instructions live at the repository root and tech-watch owns the upgrades.
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: ["@suite/platform", "@suite/ui"],
  serverExternalPackages: ["@adyen/api-library"],
  // The wiki's story and notes became the tips page (ADR-027). Temporary, so a browser that
  // followed an old link is not bound to the answer if a page comes back under that name.
  async redirects() {
    return ["/wiki/payments", "/wiki/technical"].map((source) => ({
      source,
      destination: "/wiki/tips",
      permanent: false,
    }));
  },
  // The pages get the same headers the API answers with, the Content-Security-Policy among
  // them (ADR-035).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
      },
      // The console is never indexed nor kept by a cache (ADR-036), its 404 included.
      {
        source: "/console/:path*",
        headers: Object.entries(CONSOLE_HEADERS).map(([key, value]) => ({ key, value })),
      },
      // Next applies these to API answers too and replaces the route's own header, so a
      // screenshot would get the pages' policy; the last rule that sets a header wins.
      {
        source: ATTACHMENT_SOURCE,
        headers: [{ key: "Content-Security-Policy", value: ATTACHMENT_POLICY }],
      },
    ];
  },
};

export default config;
