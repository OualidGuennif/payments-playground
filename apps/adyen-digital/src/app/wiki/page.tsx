// Spec: knowledge/components/adyen-digital.md
// The wiki's guide (ADR-025): how to use the playground, step by step, beside a drawing of it.
import { PageHeader } from "@suite/ui/components.tsx";
import { DigitalLayout } from "@/components/Layout.tsx";
import { GuideTour } from "@/components/wiki/GuideTour.tsx";
import { WikiNav } from "@/components/wiki/WikiNav.tsx";

export default function WikiGuidePage() {
  return (
    <DigitalLayout path="/wiki">
      <div className="wk-page">
        <PageHeader
          eyebrow="Wiki · Guide"
          title="Find your way around the playground"
          description="One Sessions payment, from Home to the Back Office. Scroll, and the drawing shows where each thing lives."
        />
        <WikiNav current="/wiki" />
        <GuideTour />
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
