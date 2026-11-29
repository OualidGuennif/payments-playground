import { AppShell } from "@suite/ui/components.tsx";
import type { ReactNode } from "react";
import { AmbienceToggle, SeasonalAmbience } from "./SeasonalAmbience.tsx";

export function DigitalLayout(props: { path: string; children: ReactNode }) {
  return (
    <>
      <SeasonalAmbience />
      <AppShell
        title="Digital Checkout"
        currentPath={props.path}
        minimal
        footerAction={<AmbienceToggle />}
      >
        {props.children}
      </AppShell>
    </>
  );
}
