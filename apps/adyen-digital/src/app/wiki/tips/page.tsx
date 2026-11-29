// Spec: knowledge/components/adyen-digital.md
// "10 Implementation Journey tips" (ADR-027). The bonus bodies are built here, on the server, by
// the request builders, and reach the browser as text: its bundle never imports the server.
import { PageHeader } from "@suite/ui/components.tsx";
import { DigitalLayout } from "@/components/Layout.tsx";
import { JourneyTips } from "@/components/wiki/JourneyTips.tsx";
import { TipsExtras } from "@/components/wiki/TipsExtras.tsx";
import { TIPS_TITLE } from "@/components/wiki/tips.ts";
import { WikiNav } from "@/components/wiki/WikiNav.tsx";
import { printed, samplePaymentRequest, sampleSessionRequest } from "@/server/samplePayloads.ts";

export default function WikiTipsPage() {
  return (
    <DigitalLayout path="/wiki">
      <div className="wk-page">
        <PageHeader
          eyebrow="Wiki"
          title={TIPS_TITLE}
          description="Ten things to get right, from the first line of code to go-live."
        />
        <WikiNav current="/wiki/tips" />
        <JourneyTips />
        <TipsExtras
          session={printed(sampleSessionRequest())}
          payment={printed(samplePaymentRequest())}
        />
        <footer className="wk-next">
          <p>See it run</p>
          <a className="button" href="/wiki">
            Open the live guide
          </a>
        </footer>
      </div>
    </DigitalLayout>
  );
}
