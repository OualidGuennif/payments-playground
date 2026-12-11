"use client";
// Spec: knowledge/components/adyen-digital.md
// Digital's console (ADR-036, ADR-037): the shared Analytics view, and the feedback reader.
import { ConsoleAnalytics } from "@suite/ui/ConsoleAnalytics.tsx";
import { ConsoleShell, loadAnalytics } from "@suite/ui/ConsoleShell.tsx";
import { ConsoleFeedback } from "./ConsoleFeedback";

export function DigitalConsole() {
  return (
    <ConsoleShell
      appName="Digital Checkout"
      tabs={[
        {
          id: "analytics",
          label: "Analytics",
          render: () => <ConsoleAnalytics load={loadAnalytics} app="digital" />,
        },
        { id: "feedback", label: "Feedback", render: () => <ConsoleFeedback /> },
      ]}
    />
  );
}
