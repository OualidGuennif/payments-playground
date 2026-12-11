// Spec: knowledge/components/adyen-v6-styling.md
// Optional Basic Auth for the pages and static files; the API answers its own challenge in
// serveSecurely, and both use the same check, which leaves the health routes open. A page response
// also carries the CSRF cookie, so the page's first count of a view (ADR-036) can leave before any
// API answer set it. Nothing here reads the configuration (see the digital proxy).
import { type NextRequest, NextResponse } from "next/server";
import { basicAuthChallenge, CookieJar, ensureCsrfToken } from "@suite/platform/security.ts";

export function proxy(request: NextRequest) {
  const challenge = basicAuthChallenge(request);
  if (challenge) return challenge;
  const response = NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/_next/")) return response;
  const jar = new CookieJar(request);
  ensureCsrfToken(request, jar);
  for (const cookie of jar.issued) response.headers.append("Set-Cookie", cookie);
  return response;
}

export const config = {
  matcher: ["/((?!api/|healthz).*)"],
};
