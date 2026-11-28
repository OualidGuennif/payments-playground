// Spec: knowledge/components/adyen-digital.md
// The wiki's guide (ADR-025): a live Sessions demo the reader runs, then where to go next.
import { PageHeader } from "@suite/ui/components.tsx";
import { headers } from "next/headers";
import type { Bootstrap } from "@/checkout/flow-helpers.ts";
import { DigitalLayout } from "@/components/Layout.tsx";
import { GuideNext } from "@/components/wiki/GuideNext.tsx";
import { LiveDemo } from "@/components/wiki/LiveDemo.tsx";
import { WikiNav } from "@/components/wiki/WikiNav.tsx";
import { bootstrapFor } from "@/server/api";

export default async function WikiGuidePage() {
  // Answered in-process with the page, as on a flow page: the demo knows its profile and client
  // key without a fetch of its own. Only what it reads goes to the browser.
  const { profile, clientKey, webhookUrl } = (await bootstrapFor(await headers())) as Bootstrap;
  return (
    <DigitalLayout path="/wiki">
      <div className="wk-page">
        <PageHeader
          eyebrow="Wiki · Guide"
          title="Find your way around the playground"
          description="Run one real TEST payment below and watch every message it sends. Then take the same tools to the full workbench."
        />
        <WikiNav current="/wiki" />
        <LiveDemo bootstrap={{ profile, clientKey, webhookUrl }} />
        <GuideNext />
        <footer className="wk-next">
          <p>Next, see what happens behind the checkout.</p>
          <a className="button" href="/wiki/payments">
            How a payment travels
          </a>
        </footer>
      </div>
    </DigitalLayout>
  );
}
