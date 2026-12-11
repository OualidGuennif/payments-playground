// Spec: knowledge/components/adyen-v6-styling.md
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnalyticsConsole } from "@suite/ui/ConsoleShell.tsx";
import { AmbienceToggle, SeasonalAmbience } from "@suite/ui/SeasonalAmbience.tsx";
import { consoleOpen } from "@/server/api";

export const metadata: Metadata = {
  title: "Console · Drop-in Styling",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

// Without a console password of 16 characters or more the page does not exist (ADR-036).
export default function ConsolePage() {
  if (!consoleOpen()) notFound();
  return (
    <>
      {/* Every page mounts the quiet ambience with its switch (ADR-029); the console is not
          counted, so it mounts no ActivityTracker. */}
      <SeasonalAmbience tone="quiet" />
      <main className="styling-main console-main" id="main-content">
        <div className="legal-toolbar">
          <a className="shell-glass styling-back" href="/">
            ← Back to the playground
          </a>
        </div>
        <AnalyticsConsole appName="Drop-in Styling" app="styling" />
        <footer className="styling-footer">
          <span className="styling-footer__meta">© 2026 Payments Playground</span>
          <span className="styling-footer__links">
            <AmbienceToggle />
          </span>
        </footer>
      </main>
    </>
  );
}
