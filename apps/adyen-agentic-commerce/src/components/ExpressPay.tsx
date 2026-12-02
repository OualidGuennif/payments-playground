// Spec: knowledge/components/adyen-agentic-commerce.md
"use client";
// Express checkout (owner, 2026-12-02): Apple Pay, Google Pay and PayPal, in that order, on one
// Adyen session that lists them alone. One tap pays: the wallet shares the buyer's email, name
// and phone, which go to the store before the payment goes on, and the store places no order
// without them. Every other way of paying stays on the checkout page.
import { useEffect, useRef, useState } from "react";
import "@adyen/adyen-web/styles/adyen.css";
import { api, bagPaid } from "@/lib/client";
import {
  applePayContact,
  type ExpressContact,
  googlePayContact,
  payPalContact,
} from "@/lib/expressContact";
import { shopperWords } from "@/lib/shopper-words";
import { resolvedTheme } from "@/lib/theme";

type ExpressSession = {
  id: string;
  sessionData: string;
  clientKey: string;
  amount: number;
  currency: string;
  needsContact: boolean;
};
type Authorized = { authorizedEvent: unknown };
type Decide = { resolve: () => void; reject: () => void };

// "The checkout" reads right beside both buttons: Checkout on the bag page, Continue to checkout
// in the chat.
const NO_CONTACT =
  "This wallet did not share an email, a name and a phone number, so nothing was paid. Use the checkout instead.";
const NO_WALLET = "No express wallet is available in this browser. Use the checkout instead.";

function wordsOf(error: { value: unknown } | null | undefined, fallback: string): string {
  const value = error?.value as { error?: unknown } | undefined;
  return typeof value?.error === "string" ? value.error : fallback;
}

type Props = {
  checkoutId: string;
  /** Where the buttons sit, for Adyen's analytics: the bag page or the chat. */
  page: "cart" | "minicart";
  onPaid: (orderId: string) => void;
  onBack?: () => void;
};

export function ExpressPay({ checkoutId, page, onPaid, onBack }: Props) {
  const apple = useRef<HTMLDivElement>(null);
  const google = useRef<HTMLDivElement>(null);
  const paypal = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "done" | "error">("loading");
  const [error, setError] = useState<string>();
  // Read through a ref: a new function on each render of the page must not start a new session.
  const paid = useRef(onPaid);
  paid.current = onPaid;

  useEffect(() => {
    let active = true;
    const mounted: { unmount: () => unknown }[] = [];
    (async () => {
      try {
        const { AdyenCheckout, ApplePay, GooglePay, PayPal } = await import(
          "@adyen/adyen-web/auto"
        );
        const started = await api().checkouts({ id: checkoutId })["express-session"].post();
        if (!active) return;
        if (started.error || !started.data || "error" in started.data)
          throw new Error(wordsOf(started.error, shopperWords("session_failed")));
        const session = started.data as ExpressSession;
        if (!session.clientKey?.startsWith("test_"))
          throw new Error("Only a TEST client key is accepted");
        const checkouts = () => api().checkouts({ id: checkoutId });
        // A wallet that stops made no payment: the checkout it may have claimed is freed, so the
        // checkout page can take it at once (PayPal claims before its sheet opens).
        const letGo = () =>
          void checkouts()
            ["express-release"].post({ sessionId: session.id })
            .catch(() => undefined);

        const finish = async (result?: { sessionResult?: string }) => {
          if (!active) return;
          // A payment stopped on this page (no contact, a refused claim) already said why.
          if (!result?.sessionResult)
            return setError((said) => said ?? shopperWords("payment_refused"));
          const { data, error: failed } = await checkouts()["session-result"].post({
            sessionId: session.id,
            sessionResult: result.sessionResult,
          });
          if (!active) return;
          if (failed || !data || "error" in data)
            return setError(shopperWords("result_unconfirmed"));
          const order = (data as { order?: { id: string } }).order;
          if (!order) {
            const message = (data as { messages?: { content?: string }[] }).messages?.[0];
            return setError(message?.content ?? shopperWords("payment_refused"));
          }
          bagPaid(checkoutId);
          setError(undefined);
          setState("done");
          paid.current(order.id);
        };
        const checkout = await AdyenCheckout({
          environment: "test",
          clientKey: session.clientKey,
          session: { id: session.id, sessionData: session.sessionData },
          amount: { value: session.amount, currency: session.currency },
          countryCode: "FR",
          locale: "en-US",
          // Only resolves or rejects: the payment data goes to Adyen as the wallet built it.
          beforeSubmit: async (data, _component, actions) => {
            const claim = await checkouts()["pay-intent"].post({ sessionId: session.id });
            if (!active) return actions.reject();
            if (claim.error || !claim.data || "error" in claim.data) {
              setError(wordsOf(claim.error, shopperWords("payment_unavailable")));
              return actions.reject();
            }
            setError(undefined);
            actions.resolve(data);
          },
          onPaymentCompleted: (data) => void finish(data as { sessionResult?: string }),
          onPaymentFailed: (data) => void finish(data as { sessionResult?: string }),
          onError: (e) => {
            if (!active) return;
            if (e.name === "CANCEL") return letGo();
            // PayPal reports a payment stopped here as its own error: the reason given stays.
            setError((said) => said ?? e.message);
          },
        });
        if (!active) return;

        // The wallet's contact reaches the store before the payment goes on; a wallet that
        // shares too little, or a store that refuses it, stops the payment here.
        const share =
          (read: (event: unknown) => ExpressContact | undefined) =>
          async (data: Authorized, actions: Decide) => {
            if (!session.needsContact) return actions.resolve();
            const contact = read(data.authorizedEvent);
            if (!contact) {
              setError(NO_CONTACT);
              letGo();
              return actions.reject();
            }
            const saved = await checkouts()["express-contact"].post({
              sessionId: session.id,
              ...contact,
            });
            if (saved.error || !saved.data || "error" in saved.data) {
              setError(wordsOf(saved.error, NO_CONTACT));
              letGo();
              return actions.reject();
            }
            actions.resolve();
          };
        const ink: "white" | "black" = resolvedTheme() === "dark" ? "white" : "black";
        const express = { isExpress: true, expressPage: page } as const;
        const wallets = [
          {
            host: apple.current,
            make: () =>
              new ApplePay(checkout, {
                ...express,
                buttonType: "buy",
                buttonColor: ink,
                requiredShippingContactFields: session.needsContact
                  ? ["name", "email", "phone"]
                  : [],
                onAuthorized: share(applePayContact),
              }),
          },
          {
            host: google.current,
            make: () =>
              new GooglePay(checkout, {
                ...express,
                buttonType: "buy",
                buttonColor: ink,
                buttonRadius: 24,
                buttonSizeMode: "fill",
                emailRequired: session.needsContact,
                billingAddressRequired: session.needsContact,
                billingAddressParameters: session.needsContact
                  ? { format: "MIN", phoneNumberRequired: true }
                  : undefined,
                onAuthorized: share(googlePayContact),
              }),
          },
          {
            host: paypal.current,
            make: () =>
              new PayPal(checkout, {
                ...express,
                style: { color: ink, shape: "pill" },
                blockPayPalCreditButton: true,
                blockPayPalPayLaterButton: true,
                blockPayPalVenmoButton: true,
                onAuthorized: share(payPalContact),
              }),
          },
        ];
        for (const { host, make } of wallets) {
          if (!host) continue;
          // A wallet the session or the browser does not offer is left out, never drawn dead.
          let component: ReturnType<typeof make>;
          try {
            component = make();
            await component.isAvailable();
          } catch {
            continue;
          }
          if (!active) return;
          component.mount(host);
          mounted.push(component);
        }
        setState(mounted.length ? "ready" : "none");
      } catch (e) {
        if (!active) return;
        setError((e as Error).message);
        setState("error");
      }
    })();
    return () => {
      active = false;
      for (const component of mounted) {
        try {
          component.unmount();
        } catch {
          // A wallet that already finished or removed itself needs no teardown.
        }
      }
    };
  }, [checkoutId, page]);

  return (
    <div className="express-pay space-y-3" aria-busy={state === "loading" || undefined}>
      {state === "loading" ? <p className="text-sm text-muted">Loading express checkout…</p> : null}
      <div className="space-y-2">
        <div ref={apple} />
        <div ref={google} />
        <div ref={paypal} />
      </div>
      {state === "none" ? <p className="text-sm text-muted">{NO_WALLET}</p> : null}
      {state === "done" ? <p className="text-sm text-muted">Paid. Opening your order…</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
      {onBack && state !== "done" ? (
        <button type="button" className="btn-ghost w-full" onClick={onBack}>
          Back
        </button>
      ) : null}
    </div>
  );
}
