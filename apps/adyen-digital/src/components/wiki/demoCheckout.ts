// Spec: knowledge/components/adyen-digital.md
// Adyen Web for the guide's live demo, in a module of its own: the guide imports it only when the
// reader starts the demo, so reading the page does not download the checkout.
import { AdyenCheckout, Dropin } from "@adyen/adyen-web";
import type { Core } from "@adyen/adyen-web";
import "@suite/ui/registerPaymentMethods.ts";
import type { Theme } from "@suite/ui/theme.ts";
import type { MountedComponent } from "../../checkout/client.ts";
import { methodsConfiguration } from "../../checkout/methods.ts";
import { sessionHandlers } from "../../checkout/sessions.ts";
import { DEMO } from "./demo.ts";

type AddCallback = (name: string, payload: unknown, correlationId?: string) => void;

/** AdyenCheckout on the demo's session, wired like the Sessions workbench (FlowWorkbench.tsx). */
export async function createDemoCheckout(input: {
  clientKey: string;
  correlationId: string;
  session: { id: string; sessionData: string };
  addCallback: AddCallback;
  onCompleted(result: unknown): void;
  onFailed(result: unknown): void;
  onError(cause: unknown): void;
}): Promise<Core> {
  const { addCallback } = input;
  const configuration = {
    environment: "test",
    clientKey: input.clientKey,
    countryCode: DEMO.country,
    locale: DEMO.locale,
    analytics: { enabled: false },
    showPayButton: true,
    session: input.session,
    onChange: (state: unknown) => addCallback("onChange", state),
    onActionHandled: (data: unknown) => addCallback("onActionHandled", data),
    onPaymentCompleted: (result: unknown) => {
      addCallback("onPaymentCompleted", result);
      input.onCompleted(result);
    },
    onPaymentFailed: (result: unknown) => {
      addCallback("onPaymentFailed", result);
      input.onFailed(result);
    },
    onError: (cause: unknown) => {
      addCallback("onError", cause);
      input.onError(cause);
    },
    ...sessionHandlers(input.correlationId, addCallback),
  };
  return (await AdyenCheckout(configuration as never)) as Core;
}

/**
 * Drop-in on the card form. A card the visitor saved in an earlier payment is listed above it
 * (their own, ADR-026), and the form stays the one open: the demo walks through typing a card.
 */
export function mountDemoDropin(
  checkout: Core,
  host: HTMLElement,
  input: { merchantAccount?: string; theme: Theme; addCallback: AddCallback },
): MountedComponent {
  const component = new Dropin(checkout, {
    paymentMethodsConfiguration: methodsConfiguration({
      country: DEMO.country,
      merchantAccount: input.merchantAccount,
      storeDetails: false,
      theme: input.theme,
      addCallback: input.addCallback,
    }),
    openFirstPaymentMethod: true,
    openFirstStoredPaymentMethod: false,
  });
  component.mount(host);
  return component as MountedComponent;
}
