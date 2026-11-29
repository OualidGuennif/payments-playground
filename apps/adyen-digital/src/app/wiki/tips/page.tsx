// Spec: knowledge/components/adyen-digital.md
// "Implementation tips" (ADR-027). The bonus bodies are built here, on the server, by
// the request builders, and reach the browser as text: its bundle never imports the server.
import { DigitalLayout } from "@/components/Layout.tsx";
import { BackToTop } from "@/components/wiki/BackToTop.tsx";
import { JourneyTips } from "@/components/wiki/JourneyTips.tsx";
import { PointerGlow } from "@/components/wiki/PointerGlow.tsx";
import { ShootingStars } from "@/components/wiki/ShootingStars.tsx";
import { TipsExtras } from "@/components/wiki/TipsExtras.tsx";
import { TIPS_TITLE } from "@/components/wiki/tips.ts";
import { printed, samplePaymentRequest, sampleSessionRequest } from "@/server/samplePayloads.ts";

export default function WikiTipsPage() {
  return (
    <DigitalLayout path="/wiki/tips">
      <div className="wk-page wk-page--lit">
        <ShootingStars />
        <PointerGlow />
        {/* The header names the page (owner, 2026-11-29): the title is kept for screen readers
            and the outline, and nothing of it shows. */}
        <h1 className="sr-only">{TIPS_TITLE}</h1>
        <JourneyTips />
        <TipsExtras
          session={printed(sampleSessionRequest())}
          payment={printed(samplePaymentRequest())}
        />
        <BackToTop />
      </div>
    </DigitalLayout>
  );
}
