// Spec: knowledge/components/adyen-v6-styling.md
import { TestPill } from "@suite/ui/components.tsx";
import { ActivityTracker } from "@suite/ui/ActivityTracker.tsx";
import { AmbienceToggle, SeasonalAmbience } from "@suite/ui/SeasonalAmbience.tsx";
import { ADYEN_WEB_VERSION } from "@/options/controls.ts";
import { ClientPlayground } from "@/components/ClientPlayground.tsx";

export default function Home() {
  return (
    <>
      {/* The page mounts the season's ambience itself, with the switch that hides it in its
          footer: the two always come together (ADR-029). */}
      {/* A working page: the quieter snow (owner, 2026-12-11). */}
      <SeasonalAmbience tone="quiet" />
      <ActivityTracker path="/" />
      <main className="styling-main" id="main-content">
        <ClientPlayground />
        {/* The only place on the deployed site that says what this is and who
            carries the obligations if someone copies it. It also carries the
            environment pill and the SDK version, which the toolbar no longer shows,
            and the switch that hides the season's ambience. */}
        <footer className="styling-footer">
          <span className="styling-footer__meta">
            <TestPill />© 2026 Payments Playground · Adyen Web {ADYEN_WEB_VERSION}
          </span>
          <span className="styling-footer__links">
            <AmbienceToggle />
            <a href="/disclaimer">Disclaimer</a>
          </span>
        </footer>
      </main>
    </>
  );
}
