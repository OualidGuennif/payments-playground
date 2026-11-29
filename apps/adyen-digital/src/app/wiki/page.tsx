// Spec: knowledge/components/adyen-digital.md
// The wiki's guide (ADR-025): a live Sessions demo the reader runs, then where to go next.
import { headers } from "next/headers";
import type { Bootstrap } from "@/checkout/flow-helpers.ts";
import { DigitalLayout } from "@/components/Layout.tsx";
import { GuideNext } from "@/components/wiki/GuideNext.tsx";
import { LiveDemo } from "@/components/wiki/LiveDemo.tsx";
import { TIPS_TITLE } from "@/components/wiki/tips.ts";
import { WikiNav } from "@/components/wiki/WikiNav.tsx";
import { bootstrapFor } from "@/server/api";

export default async function WikiGuidePage() {
  // Answered in-process with the page, as on a flow page: the demo knows its profile and client
  // key without a fetch of its own. Only what it reads goes to the browser.
  const { profile, clientKey, webhookUrl } = (await bootstrapFor(await headers())) as Bootstrap;
  return (
    <DigitalLayout path="/wiki">
      <div className="wk-page">
        {/* The owner's cut (2026-11-28): the tab already says Guide, so the page's title is the
            wiki's name alone. */}
        <header className="page-header">
          <h1 className="eyebrow">Wiki</h1>
        </header>
        <WikiNav current="/wiki" />
        <LiveDemo bootstrap={{ profile, clientKey, webhookUrl }} />
        <GuideNext />
        <footer className="wk-next">
          <p>Next page</p>
          <a className="button" href="/wiki/tips">
            {TIPS_TITLE}
          </a>
        </footer>
      </div>
    </DigitalLayout>
  );
}
