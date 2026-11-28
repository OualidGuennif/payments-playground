// Spec: knowledge/components/adyen-digital.md
// The guide's steps (ADR-025). `region` names the part of the workbench drawing the step lights;
// every sentence states what the playground does today, checked against its components.

export type GuideRegion =
  | "flow"
  | "scenario"
  | "pay"
  | "sdk"
  | "api"
  | "webhook"
  | "result"
  | "settings";

export interface GuideStep {
  id: string;
  region: GuideRegion;
  title: string;
  body: string[];
  link: { href: string; label: string };
}

export const GUIDE_STEPS: GuideStep[] = [
  {
    id: "pick-a-flow",
    region: "flow",
    title: "Pick a flow",
    body: [
      "Home lists five flows. Sessions is the quickest start: your server makes one call and Adyen Web runs the payment, 3D Secure included.",
      "Advanced and API only show what your own server does in Sessions' place. Pay by Link and merchant-initiated payments sit beyond the checkout.",
    ],
    link: { href: "/", label: "Open Home" },
  },
  {
    id: "set-the-scenario",
    region: "scenario",
    title: "Set the scenario",
    body: [
      "The chip at the top names the market, the amount and the integration. Tap it to change the country, language, currency or amount, or to switch between Drop-in and a single Component.",
      "Sessions and Advanced also let you turn on native 3D Secure and choose which TEST profile the server uses. The checkout restarts on its own after each change.",
    ],
    link: { href: "/sessions", label: "Open Sessions" },
  },
  {
    id: "pay-with-a-test-card",
    region: "pay",
    title: "Pay with a test card",
    body: [
      "Test cards, next to the chip, lists Adyen's TEST numbers and other methods; tap a value to copy it. A 3D Secure card opens the issuer's challenge inside the checkout.",
      "Every key and every card here is TEST, so nothing you do moves real money.",
    ],
    link: {
      href: "https://docs.adyen.com/development-resources/test-cards-and-credentials/test-card-numbers",
      label: "Adyen's test card numbers",
    },
  },
  {
    id: "adyen-web-events",
    region: "sdk",
    title: "Read what Adyen Web reported",
    body: [
      "Inspector opens beside the checkout and refreshes every few seconds. Choose Adyen Web to see its callbacks in order: onChange while the shopper types, beforeSubmit when they pay (onSubmit in Advanced), then onPaymentCompleted or onPaymentFailed.",
      "Card data and session data are taken out before anything is stored.",
    ],
    link: { href: "/wiki/technical#callbacks", label: "About callbacks" },
  },
  {
    id: "api-calls",
    region: "api",
    title: "Follow the API calls",
    body: [
      "API lists each call this server made to Adyen, with its request, its answer and how long it took. Sessions makes one, POST /sessions; Advanced adds /paymentMethods, /payments and /payments/details.",
      "Copy cURL gives you the same request to replay from a terminal, with your own key.",
    ],
    link: { href: "/wiki/technical#flows", label: "Sessions and Advanced" },
  },
  {
    id: "webhooks",
    region: "webhook",
    title: "Wait for the webhook",
    body: [
      "Webhooks shows what Adyen sent back to the server, each with its HMAC verdict. The order counts as paid only once a valid AUTHORISATION webhook arrives; a redirect or a closed tab never decides it.",
      "The progress line at the top of the inspector ticks Webhook when it lands.",
    ],
    link: { href: "/wiki/technical#webhooks", label: "About webhooks" },
  },
  {
    id: "act-on-the-order",
    region: "result",
    title: "Act on the order",
    body: [
      "When the payment ends, the result card shows Adyen's result code and opens the order in the Back Office, under the same correlation id.",
      "There you capture, refund or cancel it. A button that cannot be used says why, and one waiting for its webhook says so too.",
    ],
    link: { href: "/back-office", label: "Open the Back Office" },
  },
  {
    id: "your-own-account",
    region: "settings",
    title: "Bring your own TEST account",
    body: [
      "Settings shows the profile in use and the webhook URL to give Adyen. Add your own TEST account there under an alias only you recognise.",
      "Only this browser can open it, and every page uses it until you choose Standard again.",
    ],
    link: { href: "/settings", label: "Open Settings" },
  },
];
