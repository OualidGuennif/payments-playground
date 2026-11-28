// Spec: knowledge/components/adyen-digital.md
// The wiki's technical notes (ADR-025): a few plain sentences per topic and links to Adyen's docs,
// which stay the reference. The capability table is rendered from the same data as the Back Office.
import {
  CAPABILITIES_REVIEWED_ON,
  CAPABILITIES_SOURCE,
  PAYMENT_METHOD_CAPABILITIES,
} from "@suite/platform/lifecycle.ts";
import { PageHeader } from "@suite/ui/components.tsx";
import type { ReactNode } from "react";
import { DigitalLayout } from "@/components/Layout.tsx";
import { immediateOnThisAccount, listInWords, methodName } from "@/components/wiki/story.ts";
import { WikiNav } from "@/components/wiki/WikiNav.tsx";

const DOCS = "https://docs.adyen.com";

type DocLink = [label: string, path: string];

const NOTES: Array<{ id: string; title: string; links: DocLink[] }> = [
  {
    id: "flows",
    title: "Sessions and Advanced",
    links: [
      ["Sessions flow", "/online-payments/build-your-integration/sessions-flow/"],
      ["Advanced flow", "/online-payments/build-your-integration/advanced-flow/"],
      ["Result codes", "/online-payments/build-your-integration/payment-result-codes/"],
    ],
  },
  {
    id: "callbacks",
    title: "Adyen Web callbacks",
    links: [
      ["Upgrade to Web v6", "/online-payments/upgrade-your-integration/upgrade-to-web-v6/"],
      ["Client key and allowed origins", "/development-resources/client-side-authentication/"],
    ],
  },
  {
    id: "webhooks",
    title: "Webhooks, HMAC and idempotency",
    links: [
      ["Webhooks", "/development-resources/webhooks/"],
      ["Verify HMAC signatures", "/development-resources/webhooks/secure-webhooks"],
      ["Handle webhook events", "/development-resources/webhooks/handle-webhook-events/"],
      ["API idempotency", "/development-resources/api-idempotency"],
    ],
  },
  {
    id: "lifecycle",
    title: "Capture, cancel and refund",
    links: [
      ["Capture", "/online-payments/capture"],
      ["Cancel", "/online-payments/cancel"],
      ["Refund", "/online-payments/refund"],
    ],
  },
  {
    id: "partial",
    title: "Partial payments",
    links: [["Partial payments", "/online-payments/partial-payments/"]],
  },
  {
    id: "pbl",
    title: "Pay by Link",
    links: [
      ["Pay by Link", "/unified-commerce/pay-by-link/"],
      ["Create payment links", "/unified-commerce/pay-by-link/create-payment-links/"],
    ],
  },
  {
    id: "mit",
    title: "Tokens and merchant-initiated payments",
    links: [
      ["Tokenization", "/online-payments/tokenization/"],
      ["Create tokens", "/online-payments/tokenization/create-tokens/"],
      ["Make token payments", "/online-payments/tokenization/make-token-payments/"],
    ],
  },
  {
    id: "pci",
    title: "API only and PCI",
    links: [
      ["Custom card integration", "/payment-methods/cards/custom-card-integration/"],
      ["PCI DSS guide", "/development-resources/pci-dss-compliance-guide/"],
    ],
  },
  {
    id: "troubleshooting",
    title: "When something goes wrong",
    links: [
      ["Error codes", "/development-resources/error-codes/"],
      ["Test card numbers", "/development-resources/test-cards-and-credentials/test-card-numbers"],
      ["3D Secure", "/online-payments/3d-secure/"],
    ],
  },
];

function Note(props: { id: string; children: ReactNode }) {
  const note = NOTES.find((entry) => entry.id === props.id);
  if (!note) return null;
  return (
    <section id={note.id} className="wk-note-section" aria-labelledby={`${note.id}-title`}>
      <h2 id={`${note.id}-title`}>{note.title}</h2>
      {props.children}
      <ul className="wk-doc-links" aria-label={`${note.title} in Adyen's docs`}>
        {note.links.map(([label, path]) => (
          <li key={path}>
            <a href={`${DOCS}${path}`} target="_blank" rel="noopener noreferrer">
              {label}
              <span aria-hidden="true">↗</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Mark(props: { yes: boolean }) {
  return (
    <>
      <span aria-hidden="true" className={props.yes ? "wk-yes" : "wk-no"}>
        {props.yes ? "✓" : "–"}
      </span>
      <span className="sr-only">{props.yes ? "Yes" : "No"}</span>
    </>
  );
}

export default function WikiTechnicalPage() {
  const methods = Object.values(PAYMENT_METHOD_CAPABILITIES);
  const atOnceHere = immediateOnThisAccount(PAYMENT_METHOD_CAPABILITIES);
  return (
    <DigitalLayout path="/wiki">
      <div className="wk-page">
        <PageHeader
          eyebrow="Wiki"
          title="Technical notes"
          description="What this playground does, checked against Adyen Web 6.48.1 and Checkout API v72. Each note links to Adyen's docs."
        />
        <WikiNav current="/wiki/technical" />
        <div className="wk-notes">
          <nav className="wk-toc" aria-label="On this page">
            <ol>
              {NOTES.map((note) => (
                <li key={note.id}>
                  <a href={`#${note.id}`}>{note.title}</a>
                </li>
              ))}
            </ol>
          </nav>
          <article className="wk-notes__body">
            <Note id="flows">
              <p>
                <strong>Sessions.</strong> Your server makes one call, <code>POST /sessions</code>,
                and passes the <code>id</code> and <code>sessionData</code> it gets back to Adyen
                Web, which runs the rest: payment methods, the payment, 3D Secure and redirects.
              </p>
              <p>
                <strong>Advanced.</strong> Your server makes each call itself (
                <code>/paymentMethods</code>, <code>/payments</code>, <code>/payments/details</code>
                ) and hands every answer back to Adyen Web. You control each step and own more code.
              </p>
              <p>
                In both, the page the shopper lands on does not settle the order: the AUTHORISATION
                webhook does. This playground never polls <code>GET /sessions/{"{id}"}</code>,
                because Adyen does not update the status it returns. Drop-in shows every method in
                one form; a Component mounts one.
              </p>
            </Note>

            <Note id="callbacks">
              <p>
                Adyen Web reports what happens in the browser through callbacks:{" "}
                <code>onChange</code> as the shopper types, <code>beforeSubmit</code> (Sessions) or{" "}
                <code>onSubmit</code> (Advanced) when they pay, <code>onAdditionalDetails</code>{" "}
                after a redirect or a challenge, then <code>onPaymentCompleted</code> or{" "}
                <code>onPaymentFailed</code>. <code>onError</code> catches what breaks on the way.
              </p>
              <p>
                The inspector lists them in order and stores their payloads whole, encrypted card
                fields and <code>sessionData</code> included: on TEST these are debug data. API
                keys, passwords and authorisation headers are redacted first. A callback tells you
                what the shopper saw; the order still waits for its webhook.
              </p>
            </Note>

            <Note id="webhooks">
              <p>
                This server checks each webhook's HMAC signature first, stores it, answers{" "}
                <code>[accepted]</code>, and only then updates the order. One item with a bad
                signature refuses the whole delivery, so Adyen sends it again.
              </p>
              <p>
                Adyen can send an event twice, late or out of order. Events are matched on their PSP
                references, event code and success flag, so a repeat changes nothing. Every capture,
                cancel and refund carries an <code>Idempotency-Key</code> (a UUID, reused on a
                retry), and Adyen answers a repeat with its first response.
              </p>
            </Note>

            <Note id="lifecycle">
              <p>
                An authorised payment only reserves the money. Capture takes it; before that, cancel
                releases it; after it, you refund. Each request answers <code>received</code>, and
                the CAPTURE, CANCELLATION or REFUND webhook brings the outcome. A CAPTURE_FAILED or
                REFUNDED_REVERSED can still arrive days later.
              </p>
              <p>
                Capture is immediate, delayed or manual depending on the merchant account's setting
                in the Customer Area (the capture delay, for the account or per payment method), or
                per payment with <code>captureDelayHours</code>. On this playground's TEST account,
                cards and most methods are captured by hand in the Back Office
                {atOnceHere.length ? `; ${listInWords(atOnceHere)} at once` : ""}. Several partial
                captures of one payment also need Adyen Support to enable them.
              </p>
              <div className="wk-table-wrap">
                <table className="wk-table">
                  <caption className="sr-only">What each payment method supports</caption>
                  <thead>
                    <tr>
                      <th scope="col">Method</th>
                      <th scope="col">Separate capture</th>
                      <th scope="col">Partial capture</th>
                      <th scope="col">Several partial captures</th>
                      <th scope="col">Partial refund</th>
                      <th scope="col">Several partial refunds</th>
                      <th scope="col">On this account</th>
                    </tr>
                  </thead>
                  <tbody>
                    {methods.map((method) => (
                      <tr key={method.paymentMethod}>
                        <th scope="row">
                          <a href={method.sourceUrl} target="_blank" rel="noopener noreferrer">
                            {methodName(method.paymentMethod)}
                          </a>
                          <code>{method.paymentMethod}</code>
                        </th>
                        <td data-label="Separate capture">
                          <Mark yes={method.separateCapture} />
                        </td>
                        <td data-label="Partial capture">
                          <Mark yes={method.partialCapture} />
                        </td>
                        <td data-label="Several partial captures">
                          <Mark yes={method.multiplePartialCaptures} />
                        </td>
                        <td data-label="Partial refund">
                          <Mark yes={method.partialRefund} />
                        </td>
                        <td data-label="Several partial refunds">
                          <Mark yes={method.multiplePartialRefunds} />
                        </td>
                        <td data-label="On this account">
                          {!method.separateCapture
                            ? "At once, by design"
                            : method.automaticCapture
                              ? "At once"
                              : "Manual"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="wk-source">
                From Adyen's feature table on{" "}
                <a href={CAPABILITIES_SOURCE} target="_blank" rel="noopener noreferrer">
                  docs.adyen.com/payment-methods
                </a>
                , checked {CAPABILITIES_REVIEWED_ON} and every three months since. The Back Office
                reads the same table.
              </p>
            </Note>

            <Note id="partial">
              <p>
                When a gift card does not cover the total, an order holds the payments together: the
                gift card pays its balance and a second method pays the rest. With Sessions, Adyen
                Web runs the order and calls <code>onOrderUpdated</code> after each part. With
                Advanced, your server checks the balance (<code>/paymentMethods/balance</code>),
                creates the order (<code>/orders</code>) and sends each payment with it.
              </p>
              <p>
                Treat the order as paid once ORDER_CLOSED arrives with <code>success=true</code>; an
                expired or cancelled order closes with <code>success=false</code>. Since Adyen Web
                6.48, a part-paid Sessions checkout survives a reload: the playground keeps the
                latest <code>sessionData</code> and mounts the same session again.
              </p>
            </Note>

            <Note id="pbl">
              <p>
                A payment link opens a page Adyen hosts. It lasts 24 hours by default and up to 70
                days. A refused attempt ends only that attempt: the link stays open until it is paid
                or expires, and Adyen expires it after five failed tries.
              </p>
            </Note>

            <Note id="mit">
              <p>
                With the shopper's consent, a first payment stores their card as a token. A later
                payment you start yourself, such as a subscription renewal, sends{" "}
                <code>storedPaymentMethodId</code>, the <code>shopperReference</code> the card was
                stored under, <code>shopperInteraction: ContAuth</code> and a{" "}
                <code>recurringProcessingModel</code> of <code>Subscription</code> or{" "}
                <code>UnscheduledCardOnFile</code>. Keep personal data out of{" "}
                <code>shopperReference</code>. Here each visitor has their own: the server derives
                it from the visitor's session cookie, which lasts 30 days, so you see and charge
                only the cards you saved.
              </p>
            </Note>

            <Note id="pci">
              <p>
                A custom card form still keeps card numbers away from your page: Adyen's secured
                fields are frames that encrypt each value before your code sees it. This server
                refuses any request with a raw card number or CVC and never stores card data. A
                custom form does not remove your PCI obligations.
              </p>
            </Note>

            <Note id="troubleshooting">
              <ul className="wk-checklist">
                <li>
                  <strong>The checkout does not load, or answers 403.</strong> Add this page's exact
                  origin to the client key's allowed origins.
                </li>
                <li>
                  <strong>Drop-in is empty.</strong> Check the merchant account's payment methods,
                  then the country, currency and client key.
                </li>
                <li>
                  <strong>A webhook is refused with 401.</strong> Its HMAC key does not match: use
                  the key of that webhook endpoint, from the TEST Customer Area.
                </li>
                <li>
                  <strong>A Back Office button is disabled.</strong> It says why: the method cannot
                  do it, it is already done, or its webhook is on the way.
                </li>
                <li>
                  <strong>A 3D Secure redirect comes back to the wrong place.</strong> Check that
                  the return URL uses the origin you are on.
                </li>
              </ul>
            </Note>
          </article>
        </div>
      </div>
    </DigitalLayout>
  );
}
