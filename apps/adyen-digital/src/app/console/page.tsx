// Spec: knowledge/components/adyen-digital.md
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DigitalConsole } from "@/components/console/DigitalConsole.tsx";
import { DigitalLayout } from "@/components/Layout.tsx";
import { context } from "@/server/context.ts";

export const metadata: Metadata = {
  title: "Console · Digital Checkout",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

// Without a console password of 16 characters or more the page does not exist (ADR-036).
export default function ConsolePage() {
  if (!context.config.consolePassword) notFound();
  return (
    <DigitalLayout path="/console">
      <DigitalConsole />
    </DigitalLayout>
  );
}
