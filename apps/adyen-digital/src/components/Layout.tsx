import { ActivityTracker } from "@suite/ui/ActivityTracker.tsx";
import { AppShell, type ShellLink } from "@suite/ui/components.tsx";
import { AmbienceToggle, SeasonalAmbience } from "@suite/ui/SeasonalAmbience.tsx";
import type { ReactNode } from "react";
import { FeedbackButton } from "./FeedbackModal";
import { LikeButton } from "./LikeButton";

/** The header's sections, in the owner's order and words (2026-11-29): the wiki's two pages stand
 *  beside Home, and the suite's styling playground opens in a new tab, as the landing page links
 *  it. The Back Office left the bar on his word; the front page's tile leads to it. */
const NAV: readonly ShellLink[] = [
  { label: "Home", href: "/" },
  { label: "Wiki", href: "/wiki" },
  { label: "Implementation", href: "/wiki/tips" },
  { label: "Styling & CSS", href: "https://styling.payments-playground.com" },
];

export function DigitalLayout(props: { path: string; children: ReactNode }) {
  return (
    <>
      {/* The front page keeps the full snow; a flow, the wiki or the Back Office a quieter one
          (owner, 2026-12-11). */}
      <SeasonalAmbience tone={props.path === "/" ? "full" : "quiet"} />
      <ActivityTracker path={props.path} />
      <AppShell
        title="Digital Checkout"
        currentPath={props.path}
        minimal
        nav={NAV}
        footerAction={<AmbienceToggle />}
        headerActions={
          <>
            <LikeButton />
            <FeedbackButton />
          </>
        }
      >
        {props.children}
      </AppShell>
    </>
  );
}
