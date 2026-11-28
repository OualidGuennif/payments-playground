// Spec: knowledge/components/adyen-digital.md
// "How a payment travels" (ADR-025). The method lists come from the capability table here, on the
// server, so the browser bundle never imports the platform package.
import { PAYMENT_METHOD_CAPABILITIES } from "@suite/platform/lifecycle.ts";
import { PageHeader } from "@suite/ui/components.tsx";
import { DigitalLayout } from "@/components/Layout.tsx";
import { PaymentStory } from "@/components/wiki/PaymentStory.tsx";
import { immediateByDesign, immediateOnThisAccount } from "@/components/wiki/story.ts";
import { WikiNav } from "@/components/wiki/WikiNav.tsx";

export default function WikiPaymentsPage() {
  return (
    <DigitalLayout path="/wiki">
      <div className="wk-page">
        <PageHeader
          eyebrow="Wiki · Story"
          title="How a payment travels"
          description="Follow one €42.00 order from the shopper's browser to your account. Scroll at your own pace; the drawing follows."
        />
        <WikiNav current="/wiki/payments" />
        <PaymentStory
          byDesign={immediateByDesign(PAYMENT_METHOD_CAPABILITIES)}
          onThisAccount={immediateOnThisAccount(PAYMENT_METHOD_CAPABILITIES)}
        />
        <footer className="wk-next">
          <p>Want the details behind each step?</p>
          <a className="button" href="/wiki/technical">
            Technical notes
          </a>
        </footer>
      </div>
    </DigitalLayout>
  );
}
