// Spec: knowledge/components/adyen-v6-styling.md
import { DisclaimerPage, ThemeToggle } from "@suite/ui/components.tsx";
import { ActivityTracker } from "@suite/ui/ActivityTracker.tsx";
import { AmbienceToggle, SeasonalAmbience } from "@suite/ui/SeasonalAmbience.tsx";

const REPOSITORY = "https://github.com/OualidGuennif/payments-playground";

export default function Disclaimer() {
  return (
    <>
      {/* The page mounts the season's ambience itself, with the switch that hides it in its
          footer: the two always come together (ADR-029). */}
      {/* A working page: the quieter snow (owner, 2026-12-11). */}
      <SeasonalAmbience tone="quiet" />
      <ActivityTracker path="/disclaimer" />
      <main className="styling-main" id="main-content">
        {/* This app has no shared shell, so the page carries its own toolbar,
            otherwise there is no way back to the playground. */}
        <div className="legal-toolbar">
          <a className="shell-glass styling-back" href="/">
            ← Back to the playground
          </a>
          <div className="shell-glass">
            <ThemeToggle />
          </div>
        </div>
        <div className="legal-shell">
          <DisclaimerPage appName="Drop-in Styling" repositoryUrl={REPOSITORY} />
        </div>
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
