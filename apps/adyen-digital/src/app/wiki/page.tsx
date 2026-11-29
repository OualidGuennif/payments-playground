// Spec: knowledge/components/adyen-digital.md
// The wiki's guide (ADR-025): a live Sessions demo the reader runs, then where to go next.
import { headers } from "next/headers";
import type { Bootstrap } from "@/checkout/flow-helpers.ts";
import { DigitalLayout } from "@/components/Layout.tsx";
import { GuideNext } from "@/components/wiki/GuideNext.tsx";
import { LiveDemo } from "@/components/wiki/LiveDemo.tsx";
import { bootstrapFor } from "@/server/api";

export default async function WikiGuidePage() {
  // Answered in-process with the page, as on a flow page: the demo knows its profile and client
  // key without a fetch of its own. Only what it reads goes to the browser.
  const { profile, clientKey, webhookUrl } = (await bootstrapFor(await headers())) as Bootstrap;
  return (
    <DigitalLayout path="/wiki">
      <div className="wk-page">
        {/* The header names the page (owner, 2026-11-29): the title is kept for screen readers
            and the outline, and nothing of it shows. */}
        <h1 className="sr-only">The Guide</h1>
        <LiveDemo bootstrap={{ profile, clientKey, webhookUrl }} />
        <GuideNext />
      </div>
    </DigitalLayout>
  );
}
