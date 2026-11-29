import { AppShell, type ShellLink } from "@suite/ui/components.tsx";
import { AmbienceToggle, SeasonalAmbience } from "@suite/ui/SeasonalAmbience.tsx";
import type { ReactNode } from "react";

/** The header's sections, in the owner's order (2026-11-29): the wiki's two pages stand beside
 *  Home, and the suite's styling playground opens in a new tab, as the landing page links it. */
const NAV: readonly ShellLink[] = [
  { label: "Home", href: "/" },
  { label: "The Guide", href: "/wiki" },
  { label: "Implementation Tips", href: "/wiki/tips" },
  { label: "Styling & CSS", href: "https://styling.payments-playground.com" },
  { label: "Back Office", href: "/back-office" },
];

export function DigitalLayout(props: { path: string; children: ReactNode }) {
  return (
    <>
      <SeasonalAmbience />
      <AppShell
        title="Digital Checkout"
        currentPath={props.path}
        minimal
        nav={NAV}
        footerAction={<AmbienceToggle />}
      >
        {props.children}
      </AppShell>
    </>
  );
}
