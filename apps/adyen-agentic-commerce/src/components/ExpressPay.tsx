// Spec: knowledge/components/adyen-agentic-commerce.md
"use client";
// Express payment (owner, 2026-12-02): Apple Pay, Google Pay and PayPal, alike (owner,
// 2026-12-03: the three looked unrelated), Google Pay and Apple Pay sharing a row, Apple Pay on
// the right, and PayPal on its own (owner, 2026-12-05; each cell clips its wallet, after two on a row ran under each
// other in Safari on 2026-12-03), on one Adyen session that lists them alone. One tap pays: the wallet shares the buyer's email, name
// and phone, which go to the store with the claim of the checkout before the payment goes on,
// and the store places no order without them. Apple Pay's sheet also asks where the order goes
// (owner, 2026-12-03), as Adyen's Apple Pay express guide sets it: the address in the shipping
// contact, the country checked while the sheet is open. Google Pay's sheet asks the address too
// and lets the shopper choose standard or express delivery, as Adyen's Google Pay express guide
// sets it: the session starts not payable, and the store makes it payable at its own final
// amount just before the wallet submits. PayPal's lightbox shows the PayPal address and the
// same two deliveries, as Adyen's PayPal express guide sets it: each change goes through the
// store, which sends Adyen the PayPal order's amount. Every other way of paying stays on the
// checkout page.
import { useEffect, useRef, useState } from "react";
import "@adyen/adyen-web/styles/adyen.css";
import { afterAccepted, stillPaying, UNCONFIRMED } from "@/lib/acceptedWait";
import { api, bagPaid } from "@/lib/client";
import { DELIVERY_COUNTRIES, type ShipTo } from "@/lib/delivery";
import {
  applePayAddress,
  applePayContact,
  deliversTo,
  type ExpressContact,
  type ExpressDelivery,
  type ExpressMethod,
  DELIVERY_AREA,
  googlePayAddress,
  googlePayChange,
  googlePayContact,
  googlePayMethod,
  googlePayOptions,
  googlePayTransaction,
  payPalAddress,
  payPalContact,
  payPalMethod,
  repricedRefusal,
  sessionOver,
} from "@/lib/expressContact";
import { sharedStart } from "@/lib/sharedStart";
import { shopperWords } from "@/lib/shopper-words";
import { resolvedTheme } from "@/lib/theme";

type ExpressSession = {
  id: string;
  sessionData: string;
  clientKey: string;
  amount: number;
  currency: string;
  needsContact: boolean;
  needsAddress: boolean;
  /** Given to this page alone: each call below proves with it that this page started the session. */
  claimKey?: string;
  /** Standard and express at the store's prices, when the order ships. */
  delivery?: ExpressDelivery;
};
type Authorized = { authorizedEvent: unknown };
type Decide = { resolve: () => void; reject: () => void };

// "The checkout" reads right beside the Checkout button, on the bag page and in the chat.
const NO_CONTACT =
  "This wallet did not share an email, a name and a phone number, so nothing was paid. Use the checkout instead.";
const NO_ADDRESS =
  "This wallet did not share a full delivery address, so nothing was paid. Use the checkout instead.";
// The name on Apple Pay's total line, given again with each update of its sheet.
const STORE = "Atelier Velune";
const NO_WALLET = "No express wallet is available in this browser. Use the checkout instead.";

function wordsOf(error: { value: unknown } | null | undefined, fallback: string): string {
  const value = error?.value as { error?: unknown } | undefined;
  return typeof value?.error === "string" ? value.error : fallback;
}
const codeOf = (error: { value: unknown } | null | undefined): unknown =>
  (error?.value as { code?: unknown } | undefined)?.code;

type Props = {
  checkoutId: string;
  /** Where the buttons sit, for Adyen's analytics: the bag page or the chat. */
  page: "cart" | "minicart";
  onPaid: (orderId: string) => void;
  /** A wallet's payment went on to Adyen (true) or came back refused or cancelled (false). */
  onPaying?: (paying: boolean) => void;
  /** What the page priced the checkout with: the wallets are drawn again when it changes. */
  priced?: string;
  /** The store refused a claim because the price changed: the page reads its own total again. */
  onRepriced?: () => void;
};

export function ExpressPay({ checkoutId, page, onPaid, onPaying, priced, onRepriced }: Props) {
  const apple = useRef<HTMLDivElement>(null);
  const google = useRef<HTMLDivElement>(null);
  const paypal = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<
    "loading" | "ready" | "none" | "accepted" | "waiting" | "unconfirmed" | "done" | "error"
  >("loading");
  const [error, setError] = useState<string>();
  // Adyen Web said a wallet's payment went through: the wallets leave, and the store is read
  // until it holds the order Adyen's webhook places (ADR-034).
  const [accepted, setAccepted] = useState(false);
  // Counts the times the wallets were drawn again on a new session after the store refused theirs.
  const [round, setRound] = useState(0);
  // Read through a ref: a new function on each render of the page must not start a new session.
  const paid = useRef(onPaid);
  paid.current = onPaid;
  const repriced = useRef(onRepriced);
  repriced.current = onRepriced;
  const paying = useRef(onPaying);
  paying.current = onPaying;
  // The reason of a repriced refusal stays through the redraws it causes, until the next tap on
  // a wallet; any other message goes when the wallets are drawn again for a new price.
  const explained = useRef(false);

  // No payment outlives the wallets that started it, as far as this page can show: leaving
  // frees whoever held them in place, and so does drawing them again (below).
  useEffect(() => () => paying.current?.(false), []);

  useEffect(() => {
    if (accepted) return;
    let active = true;
    const mounted: { unmount: () => unknown }[] = [];
    paying.current?.(false);
    setState("loading");
    if (!explained.current) setError(undefined);
    (async () => {
      try {
        const { AdyenCheckout, ApplePay, GooglePay, PayPal } = await import(
          "@adyen/adyen-web/auto"
        );
        // Wallets drawn at once for one checkout share one session: each session is a new payment
        // attempt, and only the newest may pay (src/lib/sharedStart.ts).
        const started = await sharedStart(checkoutId, () =>
          api().checkouts({ id: checkoutId })["express-session"].post(),
        );
        if (!active) return;
        if (started.error || !started.data || "error" in started.data)
          throw new Error(wordsOf(started.error, shopperWords("session_failed")));
        const session = started.data as ExpressSession;
        if (!session.clientKey?.startsWith("test_"))
          throw new Error("Only a TEST client key is accepted");
        const checkouts = () => api().checkouts({ id: checkoutId });
        // Why this page stopped the payment under way. Adyen Web then reports a failure of its
        // own (a refusal, or PayPal's "parsing" error), which must not replace the reason given.
        let stopped: string | undefined;
        // The sheet's delivery became the checkout's with a claim that passed. If that payment
        // then fails, the page's total is of the old delivery and is read again. The wallets
        // are drawn again too, on a session of the new delivery, but only once the store has
        // Adyen's answer: until then this payment still holds the checkout, and a new session
        // would be refused.
        let rechosen = false;
        // The delivery PayPal's lightbox last chose, as the store answered it.
        let payPalChose: ExpressMethod | undefined;
        // PayPal's click made this session payable at the price without delivery, which no
        // other wallet can pay: a lightbox closed without paying draws the wallets again on a
        // new session, so the next tap, on any wallet, pays at once.
        let payPalOpened = false;
        // The bag or its price is no longer this session's: the wallets are drawn again on a
        // session at the new price, and the page reads that price again, so the total above
        // them is the one they charge. The reason given stays on screen meanwhile.
        const redrawIfRepriced = (code: unknown) => {
          if (!repricedRefusal(code)) return;
          explained.current = true;
          setRound((n) => n + 1);
          repriced.current?.();
        };
        // The store made this session payable for nobody, and never will: the next tap needs a new
        // one. The reason given stays on screen, as above.
        const redrawIfOver = (code: unknown) => {
          if (repricedRefusal(code)) return redrawIfRepriced(code);
          if (!sessionOver(code)) return;
          explained.current = true;
          setRound((n) => n + 1);
        };
        const stop = (message: string, actions: Decide) => {
          stopped = message;
          setError(message);
          paying.current?.(false);
          actions.reject();
        };
        const said = () => {
          const message = stopped;
          stopped = undefined;
          return message;
        };

        // The checkout stays held for a refused payment until Adyen's webhook tells the store:
        // only then can the wallets be drawn again, on a session of the delivery last chosen.
        const redrawOnceFreed = async () => {
          for (let read = 0; read < 40 && active; read++) {
            await new Promise((done) => setTimeout(done, 1_500));
            const { data } = await checkouts().get();
            const read = data as { status?: string } | null;
            if (!active || !read?.status || read.status === "complete_in_progress") continue;
            explained.current = true;
            setRound((n) => n + 1);
            return;
          }
        };
        // What Adyen Web answered is all the page knows, and it sends none of it to the store.
        const finish = (completed: boolean, result?: { resultCode?: string }) => {
          if (!completed) paying.current?.(false);
          if (!active) return;
          if (completed) {
            setError(undefined);
            setState("accepted");
            setAccepted(true);
            return;
          }
          setError(
            said() ??
              (result?.resultCode
                ? `The payment did not go through (${result.resultCode}). Try again, or use the checkout.`
                : shopperWords("payment_refused")),
          );
          if (!rechosen) return;
          repriced.current?.();
          void redrawOnceFreed();
        };
        const checkout = await AdyenCheckout({
          environment: "test",
          clientKey: session.clientKey,
          session: { id: session.id, sessionData: session.sessionData },
          amount: { value: session.amount, currency: session.currency },
          countryCode: "FR",
          locale: "en-US",
          onPaymentCompleted: (data) => finish(true, data as { resultCode?: string }),
          onPaymentFailed: (data) => finish(false, data as { resultCode?: string }),
          onError: (e) => {
            const message = said();
            paying.current?.(false);
            if (!active) return;
            if (e.name === "CANCEL") {
              // After PayPal's own teardown: its SDK still talks to the closing lightbox.
              if (payPalOpened) setTimeout(() => active && setRound((n) => n + 1), 400);
              return;
            }
            setError(message ?? e.message);
          },
          // The last step before the money: the session, made not payable, becomes payable at
          // the amount the store holds for this payment, and the payment goes on with the
          // session data Adyen answers. The browser sends no amount.
          beforeSubmit: async (data, component, actions) => {
            const latest = (
              component as { core?: { session?: { session?: { sessionData?: string } } } }
            ).core?.session?.session?.sessionData;
            // PayPal's order starts at the price without delivery: its lightbox then takes
            // the delivery, and its price, from the store.
            const payPal =
              (data as { paymentMethod?: { type?: unknown } }).paymentMethod?.type === "paypal";
            const payable = await checkouts()["express-payable"].post({
              sessionId: session.id,
              claimKey: session.claimKey,
              sessionData: latest ?? session.sessionData,
              ...(payPal ? { wallet: "paypal" } : {}),
            });
            const answer = payable.data as { sessionData?: unknown } | null;
            // Adyen Web calls no onPaymentFailed for a payment stopped here (Google Pay and Apple
            // Pay since 6.49.0), so the page ends it itself. PayPal's window is still open: its own
            // onError or CANCEL ends it.
            const refuse = () => {
              actions.reject();
              if (!payPal) finish(false);
            };
            if (!active) return refuse();
            if (payable.error || typeof answer?.sessionData !== "string") {
              redrawIfOver(codeOf(payable.error));
              stopped = wordsOf(payable.error, shopperWords("payment_unavailable"));
              setError(stopped);
              return refuse();
            }
            payPalOpened = payPal;
            paying.current?.(true);
            actions.resolve({ ...data, sessionData: answer.sessionData } as typeof data);
          },
        });
        if (!active) return;

        // The wallet authorised: its contact and the claim of the checkout reach the store in one
        // step, before the payment goes on. A wallet that shares too little, or a store that
        // refuses, stops the payment here; nothing was claimed before this (PayPal opens its
        // sheet first), so a wallet that stops never keeps the checkout from its own page.
        const share =
          (
            read: (event: unknown) => ExpressContact | undefined,
            readAddress?: (event: unknown) => ShipTo | undefined,
            readMethod?: (event: unknown) => ExpressMethod | undefined,
            wallet?: "paypal",
          ) =>
          async (data: Authorized, actions: Decide) => {
            explained.current = false;
            // From here the claim can move the checkout's delivery and total: its own page must
            // not reload under this payment.
            paying.current?.(true);
            const contact = session.needsContact ? read(data.authorizedEvent) : undefined;
            if (session.needsContact && !contact) return stop(NO_CONTACT, actions);
            // Only a wallet whose sheet asked for the address owes one.
            const asked = readAddress !== undefined && session.needsAddress;
            const address = asked ? readAddress(data.authorizedEvent) : undefined;
            if (asked && !address) return stop(NO_ADDRESS, actions);
            // The delivery chosen in the sheet, from a wallet whose sheet offered the choice.
            const delivery = asked ? readMethod?.(data.authorizedEvent) : undefined;
            const claim = await checkouts()["express-contact"].post({
              sessionId: session.id,
              claimKey: session.claimKey,
              ...contact,
              ...(address ? { address } : {}),
              ...(delivery ? { delivery } : {}),
              ...(wallet ? { wallet } : {}),
            });
            if (!active) return actions.reject();
            if (claim.error || !claim.data || "error" in claim.data) {
              // The reason shows and nothing is paid.
              redrawIfRepriced(codeOf(claim.error));
              // A session this page holds no key for (drawn before a deploy that added the key)
              // is drawn again, so the next tap claims a session of its own.
              if (codeOf(claim.error) === "not_found") setRound((n) => n + 1);
              return stop(wordsOf(claim.error, shopperWords("payment_unavailable")), actions);
            }
            setError(undefined);
            // PayPal's choice went through the store while its lightbox was open.
            const moved = wallet ? payPalChose : delivery;
            rechosen = moved !== undefined && moved !== offered?.method;
            actions.resolve();
          };
        // Google Pay's sheet asks the address and offers the delivery only for an order that
        // ships, at the prices the store gave with this session.
        const offered = session.needsAddress ? session.delivery : undefined;
        // PayPal's lightbox opened, or its address or delivery changed: the store prices the
        // delivery now chosen and sends Adyen the PayPal order's amount; the browser names a
        // method, never an amount. The PayPal order then carries Adyen's new payment data.
        const updatePayPal = async (
          component: { paymentData: string | null; updatePaymentData: (data: string) => void },
          method: ExpressMethod | undefined,
        ): Promise<boolean> => {
          const answer = await checkouts()["express-paypal"].post({
            sessionId: session.id,
            claimKey: session.claimKey,
            paymentData: component.paymentData ?? "",
            ...(method ? { method } : {}),
          });
          const data = answer.data as { paymentData?: unknown; method?: ExpressMethod } | null;
          if (!active) return false;
          if (answer.error || typeof data?.paymentData !== "string") {
            redrawIfRepriced(codeOf(answer.error));
            stopped = wordsOf(answer.error, shopperWords("payment_unavailable"));
            setError(stopped);
            return false;
          }
          component.updatePaymentData(data.paymentData);
          payPalChose = data.method;
          return true;
        };
        const ink: "white" | "black" = resolvedTheme() === "dark" ? "white" : "black";
        const express = { isExpress: true, expressPage: page } as const;
        // The wallet's mark alone, no "Buy with": Google's worded button is never under 152 px
        // wide, and two wallets share a row of 268 px in the bag's box, where it ran under Apple
        // Pay's (seen in production, 2026-12-03). The mark alone goes down to 90 px.
        const mark = "plain" as const;
        // Apple Pay's sheet: the address when the order ships, the name with it, and the email
        // and phone a checkout without contact still owes.
        const appleFields: ApplePayJS.ApplePayContactField[] = [
          ...(session.needsAddress ? (["postalAddress"] as const) : []),
          ...(session.needsAddress || session.needsContact ? (["name"] as const) : []),
          ...(session.needsContact ? (["email", "phone"] as const) : []),
        ];
        // The sheet's total never moves with the address: the fee follows the method and the
        // subtotal alone, so each update repeats the session's amount.
        const total = { label: STORE, amount: (session.amount / 100).toFixed(2) };
        const wallets = [
          {
            host: apple.current,
            make: () =>
              new ApplePay(checkout, {
                ...express,
                buttonType: mark,
                buttonColor: ink,
                totalPriceLabel: STORE,
                requiredShippingContactFields: appleFields,
                // Before the payment, Apple shares the town and the country alone: enough to
                // say in the sheet that the store delivers in Europe only. The store checks the
                // whole address again with the claim.
                ...(session.needsAddress
                  ? {
                      onShippingContactSelected: (resolve, _reject, event) => {
                        if (deliversTo(event.shippingContact?.countryCode))
                          return resolve({ newTotal: total });
                        const Problem = (window as { ApplePayError?: typeof ApplePayError })
                          .ApplePayError;
                        resolve({
                          newTotal: total,
                          errors: Problem
                            ? [new Problem("shippingContactInvalid", "countryCode", DELIVERY_AREA)]
                            : [],
                        });
                      },
                    }
                  : {}),
                onAuthorized: share(applePayContact, applePayAddress),
              }),
          },
          {
            host: google.current,
            make: () =>
              new GooglePay(checkout, {
                ...express,
                buttonType: mark,
                buttonColor: ink,
                buttonRadius: 24,
                buttonSizeMode: "fill",
                emailRequired: session.needsContact,
                billingAddressRequired: session.needsContact,
                billingAddressParameters: session.needsContact
                  ? { format: "MIN", phoneNumberRequired: true }
                  : undefined,
                ...(offered
                  ? {
                      callbackIntents: ["SHIPPING_ADDRESS", "SHIPPING_OPTION"],
                      shippingAddressRequired: true,
                      shippingAddressParameters: {
                        allowedCountryCodes: [...DELIVERY_COUNTRIES],
                      },
                      shippingOptionRequired: true,
                      shippingOptionParameters: googlePayOptions(offered),
                      transactionInfo: googlePayTransaction(offered),
                      paymentDataCallbacks: {
                        onPaymentDataChanged: async (intermediate: unknown) =>
                          googlePayChange(offered, intermediate),
                      },
                    }
                  : {}),
                onAuthorized: share(
                  googlePayContact,
                  googlePayAddress,
                  offered ? (event) => googlePayMethod(event, offered) : undefined,
                ),
              }),
          },
          {
            host: paypal.current,
            make: () =>
              new PayPal(checkout, {
                ...express,
                style: { color: ink, shape: "pill", height: 40 },
                blockPayPalCreditButton: true,
                blockPayPalPayLaterButton: true,
                blockPayPalVenmoButton: true,
                // The lightbox shows the PayPal address and the two deliveries only for an
                // order that ships; an address outside the delivery area is refused there.
                ...(offered
                  ? {
                      onShippingAddressChange: async (data, actions, component) => {
                        if (!deliversTo(data.shippingAddress?.countryCode))
                          return actions.reject(data.errors?.COUNTRY_ERROR);
                        if (!(await updatePayPal(component, undefined)))
                          return actions.reject(data.errors?.ADDRESS_ERROR);
                      },
                      onShippingOptionsChange: async (data, actions, component) => {
                        const method = payPalMethod(data.selectedShippingOption, offered);
                        if (!method || !(await updatePayPal(component, method)))
                          return actions.reject(data.errors?.METHOD_UNAVAILABLE);
                      },
                    }
                  : {}),
                onAuthorized: share(payPalContact, payPalAddress, undefined, "paypal"),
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
  }, [checkoutId, page, round, priced, accepted]);

  // The order is the webhook's: the checkout is read while this page is visible, until the store
  // holds an order or none can come (src/lib/acceptedWait.ts).
  useEffect(() => {
    if (!accepted) return;
    let active = true;
    const since = Date.now();
    (async () => {
      while (active) {
        const hidden = document.visibilityState !== "visible";
        const { data, error } = hidden
          ? { data: undefined, error: undefined }
          : await api().checkouts({ id: checkoutId }).get();
        if (!active) return;
        const waited = Date.now() - since;
        const next = afterAccepted(
          data as { status?: string; order?: { id: string } } | null | undefined,
          error?.status as number | undefined,
          waited,
        );
        // The panel keeps these wallets in place while a payment is under way; a wait that ended
        // without an order must let it open the next checkout's.
        if (!stillPaying(next)) paying.current?.(false);
        if (next.step === "order") {
          // The page hears of the order before its bag empties, so it never draws an empty bag
          // on the way to the order.
          paid.current(next.orderId);
          bagPaid(checkoutId);
          setState("done");
          return;
        }
        if (next.step === "reopened") {
          // The wallets come back on a new session, under the reason they left.
          explained.current = true;
          setError(UNCONFIRMED);
          setAccepted(false);
          return;
        }
        if (next.step === "stop") {
          setState("unconfirmed");
          return;
        }
        if (waited >= 60_000) setState("waiting");
        await new Promise((done) => setTimeout(done, next.inMs));
      }
    })();
    return () => {
      active = false;
    };
  }, [accepted, checkoutId]);

  return (
    <div className="express-pay space-y-3" aria-busy={state === "loading" || undefined}>
      {state === "loading" ? (
        <div role="status" aria-label="Loading express payment" className="skeleton h-12" />
      ) : null}
      {/* Google Pay and Apple Pay share a row, Apple Pay on the right, PayPal has its own (owner,
          2026-12-05); one of the two alone takes the row (`.express-wallet-half`). Each cell clips its wallet, so
          nothing runs under its neighbour, whatever width a wallet's own script insists on. A
          host stays empty until its wallet is mounted and then takes no room. The cell, not the
          clipped wallet, shows the keyboard's focus (`.express-wallets`). */}
      <div className="express-wallets grid grid-cols-2 gap-2 [&>div:empty]:hidden [&>div]:min-w-0 [&>div]:overflow-hidden [&>div]:rounded-full">
        <div ref={google} className="express-wallet-half" />
        <div ref={apple} className="express-wallet-half" />
        <div ref={paypal} className="col-span-2" />
      </div>
      {state === "none" ? <p className="text-sm text-muted">{NO_WALLET}</p> : null}
      {state === "accepted" ? (
        <p role="status" className="text-sm text-muted">
          Adyen accepted the payment. Opening your order…
        </p>
      ) : null}
      {state === "waiting" ? (
        <p role="status" className="text-sm text-muted">
          {shopperWords("result_unconfirmed")}
        </p>
      ) : null}
      {state === "unconfirmed" ? (
        <p role="status" className="text-sm text-muted">
          {UNCONFIRMED}
        </p>
      ) : null}
      {state === "done" ? <p className="text-sm text-muted">Paid. Opening your order…</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
    </div>
  );
}
