// Spec: knowledge/components/adyen-agentic-commerce.md
// The Docs pages as data: one page per journey, who talks to whom, in order, with the real
// endpoints of this store. The diagram and the text list both come from these steps, so they
// cannot disagree. `code` spans are written between backticks.

import signInSheet from "./webmcp-sign-in-sheet.jpg";

// Next gives an imported picture as { src, width, height }; bun test's loader gives its path.
const pictureSrc = (picture: unknown): string =>
  typeof picture === "string" ? picture : (picture as { src: string }).src;

export type Actor = { id: string; label: string };

export type Step = {
  from: string;
  to: string;
  label: string;
  text: string;
  // An answer to the step before it: drawn dashed.
  reply?: boolean;
};

// Try it sends only these, from the visitor's browser, to this origin: GETs of public documents
// and MCP tools/list. Nothing here pays, signs in or changes state.
export type TryRequest =
  | { method: "GET"; path: PublicDocument; label: string }
  | { method: "POST"; path: "/mcp"; label: string; body: { method: "tools/list" } };

export const PUBLIC_DOCUMENTS = [
  "/.well-known/poppy.json",
  "/.well-known/ucp",
  "/.well-known/oauth-authorization-server",
] as const;
type PublicDocument = (typeof PUBLIC_DOCUMENTS)[number];

export type Figure = { src: string; width: number; height: number; alt: string; caption: string };
export type Note = { id?: string; title: string; body: string[]; figure?: Figure };

// The overview's one comparison: the same three questions asked of every journey.
export type Compare = { drives: string; signIn: string; payment: string };
export const COMPARED: [keyof Compare, string][] = [
  ["drives", "Driver"],
  ["signIn", "Sign-in"],
  ["payment", "Payment"],
];

export type Doc = {
  slug: string;
  title: string;
  short: string;
  compare: Compare;
  intro: string;
  actors: Actor[];
  steps: Step[];
  // What to keep from the page, said once, after the diagram.
  summary: string[];
  notes: Note[];
  tries: TryRequest[];
  // The Back Office log channels where these messages show up.
  channels: string[];
};

export const OVERVIEW_INTRO =
  "Atelier Velune is a demo store. Its 5 journeys end in the same checkout, paid on Adyen TEST. No agent handles a card number, a password or a code.";

export const HOW_TO_READ =
  "One column per party, one arrow per message, top to bottom. A dashed arrow is an answer.";

const TOOLS_LIST: TryRequest = {
  method: "POST",
  path: "/mcp",
  label: "POST /mcp tools/list, without a token",
  body: { method: "tools/list" },
};
const AUTH_SERVER: TryRequest = {
  method: "GET",
  path: "/.well-known/oauth-authorization-server",
  label: "GET /.well-known/oauth-authorization-server",
};

export const DOCS: Doc[] = [
  {
    slug: "store",
    title: "Store",
    short: "You browse, fill a bag and pay on the checkout page.",
    compare: {
      drives: "You.",
      signIn: "Store sign-in page. Optional: a guest can buy.",
      payment: "Checkout page (Adyen Drop-in), or an express wallet.",
    },
    intro:
      "The classic shop. You fill a bag, give a contact and a delivery, and pay with Adyen's Drop-in. The other journeys end in this same checkout.",
    actors: [
      { id: "you", label: "You" },
      { id: "store", label: "Atelier Velune" },
      { id: "adyen", label: "Adyen TEST" },
    ],
    steps: [
      {
        from: "you",
        to: "store",
        label: "Browse",
        text: "`GET /api/catalog`: products, colours, sizes. No account needed.",
      },
      {
        from: "you",
        to: "store",
        label: "Add to bag",
        text: "The bag lives in your browser. Signed in, your account keeps a copy.",
      },
      {
        from: "you",
        to: "store",
        label: "POST /api/checkouts",
        text: "The store prices the bag: items, delivery, and the welcome offer on an account's first order (5 % off and a tote).",
      },
      {
        from: "you",
        to: "store",
        label: "Contact, then delivery",
        text: "A guest gives an email, a name and a phone number. Then an address or a pickup point.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /sessions",
        text: "The store opens an Adyen session for the total, with its own key.",
      },
      {
        from: "you",
        to: "adyen",
        label: "Card or wallet",
        text: "Drop-in sends the card straight to Adyen. The bag page also offers Apple Pay, Google Pay and PayPal.",
      },
      {
        from: "store",
        to: "adyen",
        label: "GET /sessions/{id}",
        text: "The store asks Adyen for the result. A refusal ends the attempt; the checkout stays open.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Webhook AUTHORISATION",
        text: "Counted only with a valid HMAC signature. It settles a payment that was still pending.",
        reply: true,
      },
      {
        from: "store",
        to: "you",
        label: "Order page",
        text: "The paid pieces leave your bag. What you added while paying stays.",
        reply: true,
      },
    ],
    summary: [
      "A guest can buy. An account adds a kept bag, orders and saved cards.",
      "The card number goes to Adyen, never to the store.",
      "An order's state comes from Adyen's answer or a signed webhook, never from the browser.",
    ],
    notes: [
      {
        title: "Saved cards",
        body: [
          "Saving a card is a zero-value check with Adyen. An assistant you connect may pay with it, within the budget you set (see MCP app).",
        ],
      },
      {
        title: "TEST only",
        body: [
          "Adyen TEST, Checkout API v72: no real money moves. Test cards are listed above the payment form.",
        ],
      },
    ],
    tries: [],
    channels: ["web", "adyen", "webhook"],
  },
  {
    slug: "lune",
    title: "Ask Lune",
    short: "The store's own chat shops with you.",
    compare: {
      drives: "Lune, the store's chat.",
      signIn: "Store sign-in page. One click then connects Lune to your account.",
      payment: "Checkout page, a wallet in the chat, or your saved card within a budget.",
    },
    intro:
      "Lune is the store's assistant, in the Personal Shopper panel. It uses the same tools as an outside assistant, through the store's own MCP server.",
    actors: [
      { id: "you", label: "You" },
      { id: "gate", label: "The gate" },
      { id: "lune", label: "Lune" },
      { id: "store", label: "Store tools" },
      { id: "adyen", label: "Adyen TEST" },
    ],
    steps: [
      {
        from: "you",
        to: "gate",
        label: "“A warm layer for winter”",
        text: "You type in the Personal Shopper panel. `POST /api/ask/messages`, 1,000 characters at most.",
      },
      {
        from: "gate",
        to: "lune",
        label: "Checked, with context",
        text: "Fixed security rules, the shop's context (page, bag, signed in or not), then a guard model. A refused message gets one fixed sentence.",
      },
      {
        from: "lune",
        to: "store",
        label: "tools/call search_catalog",
        text: "Lune calls the store's MCP server in-process, as a guest until you connect it.",
      },
      {
        from: "store",
        to: "lune",
        label: "Products",
        text: "Shown in the store's carousel, the widget ChatGPT also draws.",
        reply: true,
      },
      {
        from: "lune",
        to: "you",
        label: "Answer, carousel, bag",
        text: "A last filter reads the answer. The chat and the site share one bag.",
        reply: true,
      },
      {
        from: "you",
        to: "store",
        label: "Tap Add to bag",
        text: "Your tap goes to the same tools through `POST /api/ask/widget`. The widget cannot write to Lune.",
      },
      {
        from: "you",
        to: "store",
        label: "Checkout or Express payment",
        text: "Checkout opens the checkout page beside the chat. Express payment shows Apple Pay, Google Pay and PayPal in the bag's card.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /sessions",
        text: "An Adyen session started by the store, as in the Store journey.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Authorised",
        text: "The order comes from Adyen's answer or its signed webhook. The bag then reads Payment confirmed.",
        reply: true,
      },
    ],
    summary: [
      "One bag per browser, shared by the chat and the site.",
      "Lune has no privilege: same tools and checks as any assistant.",
      "Lune pays only with a saved card, within your budget, once connected.",
    ],
    notes: [
      {
        id: "pay-in-chat",
        title: "Pay in chat",
        body: [
          "Signed in, connect Lune in one click and set a budget. With a saved card, the bag offers Pay in chat: `complete_checkout` charges it within the budget.",
          "The store asks for your password or a passkey when your last proof is too old.",
        ],
      },
      {
        title: "Limits",
        body: [
          "Lune cannot read or type a card, a password or a code. It opens a page only when you ask or tap. Off the shop's subject, it answers one fixed sentence.",
        ],
      },
      {
        title: "Voice",
        body: [
          "A voice call reaches the same agent through the same gate. Password-protected in this demo.",
        ],
      },
    ],
    tries: [TOOLS_LIST],
    channels: ["mcp"],
  },
  {
    slug: "webmcp",
    title: "WebMCP",
    short: "The page gives its tools to the agent in your browser.",
    compare: {
      drives: "The agent in your browser.",
      signIn: "Store sign-in page, opened by the agent.",
      payment: "Adyen's hosted page, from a link.",
    },
    intro:
      "WebMCP lets the agent built into your browser use tools the page offers, through `document.modelContext` (a W3C draft; Chrome's origin trial, or `chrome://flags/#enable-webmcp-testing`). The tools do what the buttons do; none of them pays, and none takes a password or a card.",
    actors: [
      { id: "you", label: "You" },
      { id: "agent", label: "Browser agent" },
      { id: "page", label: "This page" },
      { id: "store", label: "Atelier Velune" },
    ],
    steps: [
      {
        from: "page",
        to: "agent",
        label: "Register 17 tools",
        text: "On load, with no click: the cart (`search_catalog`, `view_cart`, `add_to_cart`, `update_cart_item`, `resolve_cart`), the sign-in and sign-up pages (`start_sign_in`, `start_sign_up`), the checkout page (`start_checkout`) and the nine checkout steps (`begin_checkout` to `get_checkout_status`). Account, consent, device and Back Office pages register none.",
      },
      {
        from: "you",
        to: "agent",
        label: "“Add the shirt in M”",
        text: "You ask the agent in your browser.",
      },
      {
        from: "agent",
        to: "page",
        label: "search_catalog",
        text: "The page reads the catalogue.",
      },
      {
        from: "page",
        to: "store",
        label: "GET /api/catalog",
        text: "Read-only.",
      },
      {
        from: "agent",
        to: "page",
        label: "add_to_cart",
        text: "The piece goes into your cart.",
      },
      {
        from: "agent",
        to: "page",
        label: "begin_checkout",
        text: "The checkout starts in the conversation. The agent asks once: sign in, create an account, or guest.",
      },
      {
        from: "page",
        to: "store",
        label: "POST /api/conversation/…",
        text: "The same steps as the remote MCP: contact, delivery, an address or a saved place, the welcome offer.",
      },
      {
        from: "agent",
        to: "page",
        label: "prepare_payment",
        text: "The agent says the total. Once you confirm, the answer is the link to Adyen's hosted page.",
      },
      {
        from: "you",
        to: "page",
        label: "Pay on Adyen's page",
        text: "You pay yourself. The paid pieces then leave your cart; what you added since stays.",
      },
    ],
    summary: [
      "The tools do only what the page's buttons do.",
      "You sign in on the store's page and pay on Adyen's page. No tool does either.",
    ],
    notes: [
      {
        id: "use-case",
        title: "Use case",
        body: [
          "On 4 December 2026 the store's owner had an assistant's browser agent shop here on Adyen TEST. It found the tools with no click, filled the bag, ran the checkout in the conversation and handed over Adyen's link, once as a guest and once signed in. Both payments were confirmed.",
        ],
        figure: {
          src: pictureSrc(signInSheet),
          width: 676,
          height: 1400,
          alt: "ChatGPT's sheet titled Sign in to continue, with the store's address, an email field and a password field, over a voice call with the assistant.",
          caption:
            "ChatGPT's own sheet over the store's sign-in page. The store neither asks for it nor draws it.",
        },
      },
      {
        title: "Signing in",
        body: [
          "`start_sign_in` takes no input and opens the store's sign-in page in the same tab. You sign in there, or in the sheet your assistant may lay over it (ChatGPT does; the store neither asks for it nor draws it). On this page no tool takes a password, a code or a cookie.",
          '`view_cart` then says `signed_in`. `start_checkout` with `account: true` while signed out answers `{ started: false, reason: "sign_in_required", next_action: "start_sign_in" }`.',
        ],
      },
      {
        title: "Two bags",
        body: [
          "If your account already kept a bag, `view_cart` adds `cart_resolution` with both bags. The agent asks you, then calls `resolve_cart`. No checkout starts and no payment page is made while the question waits.",
        ],
      },
      {
        title: "Start or resume",
        body: [
          "`begin_checkout` without a `checkout_id` starts from your cart; an earlier checkout never comes back by itself. With a `checkout_id` it resumes that one. `start_checkout` opens the classic checkout page.",
        ],
      },
      {
        title: "Check it",
        body: [
          "In a browser with `document.modelContext`, run `await document.modelContext.getTools()` in the console of a shop page: it lists the seventeen tools. A browser without WebMCP shows the same pages, and nothing fails.",
        ],
      },
      {
        title: "Agent instructions",
        body: [
          "The store's MCP server and its plugin's skill say: “If you need to interact with the Atelier Velune website directly, check for the page’s WebMCP tools first. Use them for supported actions when available. Fall back to the site’s normal UI or page content only when WebMCP is unavailable or does not cover the action.”",
          "The payment is no tool's: the agent hands you the link to Adyen's page and you pay there.",
        ],
      },
    ],
    tries: [],
    channels: ["web"],
  },
  {
    slug: "mcp",
    title: "MCP app",
    short: "A chat assistant such as ChatGPT connects to the store's MCP server.",
    compare: {
      drives: "A chat assistant such as ChatGPT.",
      signIn:
        "The assistant's OAuth step, on the store's page, only when a tool needs your account.",
      payment: "Adyen's hosted page, from a link, or your saved card within a budget.",
    },
    intro:
      "`/mcp` is the store's tool server (Streamable HTTP). An assistant connects as a guest and runs the whole checkout in the conversation. The store asks for your account only when a tool needs it.",
    actors: [
      { id: "you", label: "You" },
      { id: "host", label: "Assistant" },
      { id: "store", label: "Atelier Velune" },
      { id: "adyen", label: "Adyen TEST" },
    ],
    steps: [
      {
        from: "host",
        to: "store",
        label: "POST /mcp initialize",
        text: "No token: the assistant is a guest.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/list",
        text: "25 tools. A guest may call them all; the ones that need your account answer with a sign-in request.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call search_catalog",
        text: "Products with colours, sizes and variant ids. A host that shows MCP Apps draws the store's carousel.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call create_cart",
        text: "The bag, changed with `update_cart`. A tap in the widget runs the same tool through the host.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call begin_checkout",
        text: "Without a mode: `checkout_mode_required`. The assistant asks once: sign in, create an account, or guest.",
      },
      {
        from: "host",
        to: "store",
        label: "Contact, delivery, destination",
        text: "`set_checkout_contact`, `list_delivery_options`, `select_delivery_option`, `set_checkout_destination`. An account can use `list_saved_addresses` and `apply_welcome_offer`.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call prepare_payment",
        text: "The assistant sends the total you confirmed. A different total answers `total_changed` and no payment page.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /sessions (hosted)",
        text: "The store asks Adyen for a hosted payment page. Nothing is charged yet.",
      },
      {
        from: "store",
        to: "host",
        label: "The payment link",
        text: "`action_required` with an https link, valid twenty minutes. Asking again gives the same link.",
        reply: true,
      },
      {
        from: "you",
        to: "adyen",
        label: "Pay on Adyen's page",
        text: "You pay there yourself. No card number goes through the chat.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Authorised",
        text: "Read from Adyen on your return, and from the HMAC-checked webhook.",
        reply: true,
      },
      {
        from: "host",
        to: "store",
        label: "tools/call get_checkout_status",
        text: "`payment_confirmed`, with the order. The paid pieces have left the cart.",
      },
    ],
    summary: [
      "A guest never sees an order or a saved card.",
      "You pay on Adyen's page, or a signed-in assistant charges your saved card within your budget.",
      "Code Mode cannot pay.",
    ],
    notes: [
      {
        id: "sign-in",
        title: "Sign-in",
        body: [
          '`start_sign_in` and the account tools answer a guest with a sign-in request: HTTP `401` with `WWW-Authenticate`, or for a host such as ChatGPT a tool error with `_meta["mcp/www_authenticate"]`.',
          "The assistant runs OAuth with PKCE S256. You sign in on the store's page and set a budget if it asks to pay. No tool takes a password or a code.",
        ],
      },
      {
        id: "saved-card-handler",
        title: "Saved card",
        body: [
          "A signed-in assistant can pay in the chat: `complete_checkout` names one of your saved cards (brand, last four digits, expiry). The store charges it on Adyen as a merchant-initiated payment (`ContAuth`, `UnscheduledCardOnFile`).",
          "It needs the `ucp:pay` scope and a total within `agent_budget.remaining`. Over budget: `requires_escalation`, with `continue_url` to pay yourself and `manage_url` to raise the budget.",
          "Declared in `/.well-known/ucp` as `com.payments-playground.saved_card`. The Adyen token never leaves the store.",
        ],
      },
      {
        id: "network-token-handler",
        title: "Retired: network_token",
        body: [
          "A `network_token` instrument answers `400 network_token_retired`: nothing is charged and no other card is used. Its schema address answers `410`. Use the checkout steps above.",
        ],
      },
      {
        id: "widgets",
        title: "Widgets",
        body: [
          "ChatGPT draws the store's carousel and bag in the chat. You tap, or ask the assistant; the chat keeps one cart. The widget holds no token and cannot read a card or raise its budget.",
        ],
      },
      {
        id: "connect",
        title: "Connect ChatGPT",
        body: [
          "In `chatgpt.com/plugins`, click `+`, choose Add custom MCP server and paste this store's `/mcp` address (the Agents page has it). No sign-in needed. After a store update, use Refresh on the connector.",
        ],
      },
      {
        id: "code-mode",
        title: "Code Mode",
        body: [
          "`/mcp/code` puts the same tools behind two, `search` and `execute`. The assistant sends one JavaScript function that does several steps; only its result comes back.",
          "It runs in QuickJS (WebAssembly) with no network, files or timers. Per run: 0.5 s of computing, 10 s in all, 32 MB, 20 store calls. Per address: 10 runs a minute.",
          "`complete_checkout` is refused inside it. `/mcp/code` needs a sign-in or a Poppy session. Local demo: `bun scripts/pap-agent.ts --auto-consent --code-mode`.",
        ],
      },
      {
        title: "Client requirements",
        body: [
          "Streamable HTTP is enough for a guest. For your account: OAuth from the store's sign-in request, or the device code at `/device`. A client may register at `/oauth/register` (RFC 7591).",
        ],
      },
    ],
    tries: [TOOLS_LIST, AUTH_SERVER],
    channels: ["mcp", "oauth", "adyen"],
  },
  {
    slug: "poppy",
    title: "Poppy",
    short: "How an agent with its own identity signs in (PAP 1.0).",
    compare: {
      drives: "An agent with its own identity.",
      signIn: "Store consent page: you see the agent's name and set its budget.",
      payment: "Same as MCP app.",
    },
    intro:
      "Poppy (PAP 1.0) is how an agent proves who it is. Its `client_id` is a URL on its own site, where the store reads its name and public keys. The agent signs each token request with its private key.",
    actors: [
      { id: "you", label: "You" },
      { id: "agent", label: "Agent" },
      { id: "site", label: "Agent's site" },
      { id: "store", label: "Atelier Velune" },
    ],
    steps: [
      {
        from: "agent",
        to: "store",
        label: "GET /.well-known/poppy.json",
        text: "The store's PAP document: sign-in, interfaces, scopes, the tasks endpoint.",
      },
      {
        from: "agent",
        to: "store",
        label: "GET /oauth/authorize",
        text: "The agent opens the sign-in with its `client_id` URL, its scopes and a PKCE S256 challenge.",
      },
      {
        from: "store",
        to: "site",
        label: "GET client_id document",
        text: "The store reads the agent's name, redirect URIs and `jwks_uri`. Public addresses only.",
      },
      {
        from: "store",
        to: "you",
        label: "Consent page",
        text: "You sign in, read what the agent may do, choose a budget, then Allow or Deny.",
      },
      {
        from: "you",
        to: "agent",
        label: "Redirect with a code",
        text: "Your browser returns to the agent with a one-time code.",
      },
      {
        from: "agent",
        to: "store",
        label: "POST /oauth/token",
        text: "The agent trades the code for tokens, with the PKCE verifier and a JWT signed with its private key (`private_key_jwt`).",
      },
      {
        from: "store",
        to: "site",
        label: "GET jwks_uri",
        text: "The store checks the signature against the published keys and refuses a replayed assertion.",
      },
      {
        from: "store",
        to: "agent",
        label: "Access and refresh tokens",
        text: "They carry only what you allowed.",
        reply: true,
      },
      {
        from: "agent",
        to: "store",
        label: "GET /poppy/tasks",
        text: "What agents cannot do here (create an account, save a card, change a budget, refunds). `POST /poppy/feedback` reports a failed task.",
      },
    ],
    summary: [
      "The store checks the agent's identity at every sign-in.",
      "You type your password on the store's page; the agent never gets it.",
      "Your account page lists each connected agent: lower its budget or disconnect it there.",
    ],
    notes: [
      {
        id: "today",
        title: "Used today by",
        body: [
          "Lune, the store's chat: a guest with a Poppy session, then a grant once you connect it.",
          "Code Mode: `/mcp/code` takes a sign-in or a Poppy session, and answers `401` without one.",
          "Not ChatGPT (plain MCP OAuth on `/mcp`), and not a browser agent (WebMCP).",
        ],
      },
      {
        id: "build",
        title: "Your own agent",
        body: [
          "Publish a JSON document at a URL you control: the agent's name, redirect URIs and `jwks_uri`. That URL is its `client_id`. Local demo: `bun scripts/pap-agent.ts --auto-consent`.",
        ],
      },
      {
        title: "Without a browser",
        body: [
          "The agent asks `/oauth/device_authorization` for an 8-letter code. You type it at `/device` and see the same consent page. The code lasts 10 minutes.",
        ],
      },
    ],
    tries: [
      { method: "GET", path: "/.well-known/poppy.json", label: "GET /.well-known/poppy.json" },
      AUTH_SERVER,
    ],
    channels: ["oauth", "pap"],
  },
];

// Addresses of earlier pages, each sent to the page that took its subject.
export const MOVED: Record<string, string> = {
  ucp: "mcp",
  "code-mode": "mcp",
  chatgpt: "mcp",
  adyen: "store",
};

export const docBySlug = (slug: string) => DOCS.find((d) => d.slug === slug);
