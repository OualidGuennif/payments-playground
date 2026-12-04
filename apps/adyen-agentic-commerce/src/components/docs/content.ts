// Spec: knowledge/components/adyen-agentic-commerce.md
// The Docs pages as data: one page per way of buying here, who talks to whom, in order, with the
// real endpoints of this store. The diagram and the text list both come from these steps, so they
// cannot disagree. `code` spans are written between backticks.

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

export type Note = { id?: string; title: string; body: string[] };

// The overview's one comparison: the same three questions asked of every flow.
export type Compare = { drives: string; signIn: string; payment: string };
export const COMPARED: [keyof Compare, string][] = [
  ["drives", "Who drives"],
  ["signIn", "Where you sign in"],
  ["payment", "Where the payment happens"],
];

export type Doc = {
  slug: string;
  title: string;
  short: string;
  compare: Compare;
  intro: string;
  actors: Actor[];
  steps: Step[];
  notes: Note[];
  tries: TryRequest[];
  // The Back Office log channels where these messages show up.
  channels: string[];
};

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
    title: "The store",
    short: "The classic shop: you browse, fill a bag and pay on the checkout page.",
    compare: {
      drives: "You, with the page's buttons.",
      signIn: "On the store's sign-in page. A guest skips it.",
      payment: "On the checkout page, in Adyen's Drop-in, or with an express wallet from the bag.",
    },
    intro:
      "Atelier Velune is first an ordinary online shop. You browse, fill a bag, give your contact and a delivery, then pay with Adyen's Drop-in on the checkout page. The four other flows end in the same checkout and the same orders.",
    actors: [
      { id: "you", label: "You" },
      { id: "store", label: "Atelier Velune" },
      { id: "adyen", label: "Adyen TEST" },
    ],
    steps: [
      {
        from: "you",
        to: "store",
        label: "Browse the shop",
        text: "`GET /api/catalog` answers the products with their colours and sizes. You need no account to look or to buy.",
      },
      {
        from: "you",
        to: "store",
        label: "Add to bag",
        text: "The bag lives in your browser. Once you sign in, your account keeps a copy of it, so another browser opens on the same bag.",
      },
      {
        from: "you",
        to: "store",
        label: "POST /api/checkouts",
        text: "Checkout turns the bag into a checkout. The store prices it: the items, the delivery, and on an account's first order the welcome offer (5 % off and a tote).",
      },
      {
        from: "you",
        to: "store",
        label: "Contact, then delivery",
        text: "A guest gives an email, a name and a phone number; a signed-in shopper's come from the account. Then you choose a delivery to an address or a pickup point.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /sessions",
        text: "The store opens a payment session for the checkout's total, from its server and with its own key.",
      },
      {
        from: "you",
        to: "adyen",
        label: "Card or wallet",
        text: "Drop-in sends your card straight to Adyen, so its number never reaches the store. The bag page also offers Apple Pay, Google Pay and PayPal as express buttons.",
      },
      {
        from: "store",
        to: "adyen",
        label: "GET /sessions/{id}",
        text: "When Drop-in finishes, the store asks Adyen for the session's result. A refusal ends that attempt and the checkout stays open for another.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Webhook AUTHORISATION",
        text: "Adyen also sends a webhook. The store checks its HMAC signature before it counts, and it settles a payment whose answer was still pending.",
        reply: true,
      },
      {
        from: "store",
        to: "you",
        label: "Order page",
        text: "The checkout page becomes the order. The order's pieces leave your bag, and anything you added while paying stays in it.",
        reply: true,
      },
    ],
    notes: [
      {
        title: "Guest or account",
        body: [
          "A guest can buy with an email, a name and a phone number. An account keeps your bag, your orders and the cards you save. Saving a card is a zero-value check with Adyen that stores it for later.",
          "Those saved cards are what an assistant you connect may pay with, inside the budget you give it. The MCP app page shows that payment.",
        ],
      },
      {
        title: "What an order trusts",
        body: [
          "An order's state comes from Adyen's answers and from webhooks with a valid HMAC signature. The store never takes the browser's word that a payment went through.",
        ],
      },
      {
        title: "TEST only",
        body: [
          "Every payment runs on Adyen TEST with Checkout API v72, so no real money moves. The checkout page lists Adyen's test cards above the payment form.",
        ],
      },
    ],
    tries: [],
    channels: ["web", "adyen", "webhook"],
  },
  {
    slug: "lune",
    title: "Ask Lune",
    short: "The store's own chat: Lune, the Personal Shopper, shops with you on the site.",
    compare: {
      drives: "Lune, the store's chat, and your taps in its carousel and bag.",
      signIn: "On the store's site. Connecting Lune to your account is one click there.",
      payment:
        "On the checkout page, with an express wallet in the chat, or with your saved card inside the budget you set.",
    },
    intro:
      "Lune is the store's own assistant. It lives in the Personal Shopper panel on every shop page: a side panel on a large screen, a sheet on a phone. It finds pieces, fills your bag and brings you to the payment, and it does so with the same tools an outside assistant gets, through the store's own MCP server.",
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
        text: "You type in the Personal Shopper panel, opened from the header or with Cmd/Ctrl+K. The message goes to `POST /api/ask/messages` and may hold 1,000 characters.",
      },
      {
        from: "gate",
        to: "lune",
        label: "Checked, with context",
        text: "Three checks run before the model answers: fixed security rules, the shop's context (the page you are on, your bag, whether you are signed in), then a guard model. A refused message gets one fixed, polite sentence.",
      },
      {
        from: "lune",
        to: "store",
        label: "tools/call search_catalog",
        text: "Lune calls the store's MCP server inside the store's own process. It is a guest until you connect it to your account, and every call passes the checks an outside assistant's would.",
      },
      {
        from: "store",
        to: "lune",
        label: "Products",
        text: "The answer comes back with the store's carousel, the widget ChatGPT also shows.",
        reply: true,
      },
      {
        from: "lune",
        to: "you",
        label: "Answer, carousel, bag",
        text: "A last fixed filter reads the answer before you do. The chat's bag and the site's bag are one bag, whoever fills it.",
        reply: true,
      },
      {
        from: "you",
        to: "store",
        label: "Tap Add to bag",
        text: "A tap in the carousel is your own action. The panel sends it to the same tools through `POST /api/ask/widget`, and the widget cannot write to Lune.",
      },
      {
        from: "you",
        to: "store",
        label: "Checkout or Express payment",
        text: "The bag's card offers both. Checkout opens the checkout page beside the chat. Express payment shows Apple Pay, Google Pay and PayPal inside the card.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /sessions",
        text: "Both are an Adyen session the store starts from its server, as on the classic checkout.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Authorised",
        text: "The order comes from Adyen's answer or its signed webhook. The bag in the chat then reads Payment confirmed, with the amount and the order's reference.",
        reply: true,
      },
    ],
    notes: [
      {
        id: "pay-in-chat",
        title: "Pay in chat",
        body: [
          "Signed in, you can connect Lune to your account in one click and give it a budget. If the account has a saved card, the bag then offers Pay in chat: the store charges that card with `complete_checkout`, inside the budget.",
          "The store asks for your password or a passkey first when your last proof is too old. Your account page lists Lune like any connected assistant, and you can lower its budget or disconnect it there.",
        ],
      },
      {
        title: "What Lune cannot do",
        body: [
          "Lune cannot read or type a card, a password or a code, and it cannot spend past its budget. It opens a page only when you ask for it or tap a button. Asked about anything but the shop, it answers with one sentence that says so.",
        ],
      },
      {
        title: "Voice",
        body: [
          "Where voice is switched on, a call talks to the same agent through the same gate. In this demo it sits behind a password.",
        ],
      },
      {
        title: "An agent like the others",
        body: [
          "Lune holds no shortcut into the store. Without your permission it shops as a guest, and with it, it holds a grant like the one ChatGPT gets. The Poppy page explains how the store tells agents apart.",
        ],
      },
    ],
    tries: [TOOLS_LIST],
    channels: ["mcp"],
  },
  {
    slug: "webmcp",
    title: "WebMCP",
    short: "Tools this site offers to an agent running inside your browser.",
    compare: {
      drives: "The agent built into your browser, with tools the page offers it.",
      signIn: "On the store's sign-in page. The agent only opens it.",
      payment: "On Adyen's hosted page, from a link. You pay there yourself.",
    },
    intro:
      "WebMCP lets an agent built into your browser use tools that the page itself offers, through `document.modelContext` (a W3C draft; Chrome's origin trial, or `chrome://flags/#enable-webmcp-testing`). The tools do what the buttons do, and the checkout can run in the conversation; none of them pays, and none takes a password or a card.",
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
        text: "The catalogue and the cart (`search_catalog`, `view_cart`, `add_to_cart`, `update_cart_item`, `resolve_cart`), the store's sign-in and sign-up pages (`start_sign_in`, `start_sign_up`), the classic checkout page (`start_checkout`) and the nine steps of the checkout in the conversation (`begin_checkout` to `get_checkout_status`), each with an input and output schema, as soon as the page has loaded, with no click. Account, consent, device and Back Office pages register none.",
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
        text: "The page reads the catalogue as the shop page does.",
      },
      {
        from: "page",
        to: "store",
        label: "GET /api/catalog",
        text: "A read-only call; it changes nothing.",
      },
      {
        from: "agent",
        to: "page",
        label: "add_to_cart",
        text: "A product in a colour and size goes into your cart on this site, as the button would do it.",
      },
      {
        from: "agent",
        to: "page",
        label: "begin_checkout",
        text: "The checkout starts in the conversation, from your cart. The first time the agent asks you once: sign in, create an account, or continue as a guest.",
      },
      {
        from: "page",
        to: "store",
        label: "POST /api/conversation/…",
        text: "The same steps the remote MCP runs: your contact, the delivery, an address (typed, or one of your account's saved places by its id), the welcome offer when your account may have it.",
      },
      {
        from: "agent",
        to: "page",
        label: "prepare_payment",
        text: "The agent says the total; once you confirm it, the answer is the link to Adyen's hosted payment page.",
      },
      {
        from: "you",
        to: "page",
        label: "Pay on Adyen's page",
        text: "You open the link and pay yourself; the agent never pays. When Adyen confirms, the order's own pieces leave your cart, and what you added since stays.",
      },
    ],
    notes: [
      {
        id: "use-case",
        title: "A browser agent at work",
        body: [
          "Some assistants browse for you in a browser of their own, and ChatGPT's agent is one of them. On 4 December 2026 the store's owner had such an agent shop here on Adyen TEST. It found the page's tools with no click, filled the bag, ran the checkout in the conversation and handed over the link to Adyen's page. It did this once as a guest and once signed in, and both payments were confirmed.",
          "When the agent opens the store's sign-in page, the assistant may lay its own secure sheet over it, as ChatGPT does. You sign in there or on the page itself. The store does not ask for that sheet and does not draw it.",
          "A screenshot of that run will be added here.",
        ],
      },
      {
        title: "Separate from /mcp",
        body: [
          "WebMCP needs no sign-in or token: it acts in your browser, with your cart. A remote assistant uses `/mcp` instead.",
        ],
      },
      {
        title: "Signing in",
        body: [
          "Browsing, the cart and a guest checkout never ask for it. When you want your account (your details, your saved cards), the agent calls `start_sign_in`: it takes no input and opens this store's own sign-in page in the same tab, with a return to the page you were on, chosen by the store. You sign in on that page, or in the secure sheet your assistant may show over it; no tool takes a password, a code or a cookie, and the tool never says you signed in.",
          'Back on the page, the agent reads the tools again: `view_cart` says `signed_in` and shows the same cart. `start_checkout` with `account: true` while signed out makes no checkout and answers `{ started: false, reason: "sign_in_required", next_action: "start_sign_in" }`. Already signed in, `start_sign_in` answers `already_signed_in` and opens nothing. These names are this store\'s own, not part of WebMCP.',
        ],
      },
      {
        title: "Two bags after signing in",
        body: [
          "If your account already kept a bag and you sign in with another one, the page asks which to keep. The agent gets the same question: `view_cart` adds `cart_resolution`, with what each bag holds and the two answers, Keep both or Keep only this bag. It asks you, then calls `resolve_cart` with your choice. No checkout starts and no payment page is made while the question waits, and an answer already given is not applied twice.",
        ],
      },
      {
        title: "Starting, or going on",
        body: [
          "`begin_checkout` without a `checkout_id` starts from your cart: an earlier checkout, paid, expired or another account's, never comes back by itself. With a `checkout_id` it goes on with that checkout, and a paid one is only read. `start_checkout` is the classic checkout page: for when you want to finish on the page yourself, or when the conversation's steps cannot be used.",
        ],
      },
      {
        title: "Where and when",
        body: [
          "Every page registers the seventeen tools once it has loaded its scripts, with no click and no visit to these docs first, except the account, consent, device and Back Office pages. Moving between shopping pages registers nothing twice, and going to one of those four removes the tools. `add_to_cart` takes a product id with a colour and a size and answers the variant it added; without a colour or size the product has several of, it adds nothing and lists the choices.",
        ],
      },
      {
        title: "Check it",
        body: [
          "In a browser with `document.modelContext`, run `await document.modelContext.getTools()` in the console of any shop page: it lists the seventeen tools, from `add_to_cart` to `view_cart`. That shows the tools are exposed, not that an agent chose them. A browser without WebMCP shows the same pages and buttons, and nothing fails.",
        ],
      },
      {
        title: "For an agent that opens this site",
        body: [
          "The store's MCP server and its plugin's skill say it in these words: “If you need to interact with the Atelier Velune website directly, check for the page’s WebMCP tools first. Use them for supported actions when available. Fall back to the site’s normal UI or page content only when WebMCP is unavailable or does not cover the action.”",
          "The payment is no tool's: the agent hands you the link to Adyen's page and you pay there. Where you have to act yourself (signing in, creating an account, paying), the agent opens the store's page and leaves it to you.",
        ],
      },
    ],
    tries: [],
    channels: ["web"],
  },
  {
    slug: "mcp",
    title: "MCP app",
    short: "The tool server a chat assistant such as ChatGPT connects to, with Code Mode.",
    compare: {
      drives: "A chat assistant such as ChatGPT, from its own servers.",
      signIn:
        "In the assistant's own sign-in step, on the store's page, and only when a tool needs your account.",
      payment:
        "On Adyen's hosted page, from a link, or with your saved card inside the budget you set.",
    },
    intro:
      "MCP is how a chat assistant calls tools on a remote server. This store's server is `/mcp`, over Streamable HTTP. An assistant connects and shops as a guest, and the whole checkout can run in the conversation. The store asks for your account only when a tool needs it. Hosts that show MCP Apps, ChatGPT among them, also draw the store's carousel and bag in the chat.",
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
        text: "The assistant connects with no token. It is a guest, and the store answers at once.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/list",
        text: "The store lists 25 tools, and each says who may call it in `securitySchemes`. A guest may call them all. The ones that need your account, `get_order` and `get_profile` among them, answer a guest with the store's request to sign in.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call search_catalog",
        text: "Products with their colours, sizes and variant ids. The tool names the carousel widget in `_meta.ui.resourceUri`, so a host that shows MCP Apps draws it in the chat.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call create_cart",
        text: "The bag, changed afterwards with `update_cart`. In the widget a tap does the same: the widget holds no token and asks the host to run the tool.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call begin_checkout",
        text: "Without a mode the answer is `checkout_mode_required`. The assistant asks you once whether you sign in, create an account or go on as a guest, then calls again with your choice.",
      },
      {
        from: "host",
        to: "store",
        label: "Contact, delivery, destination",
        text: "`set_checkout_contact`, `list_delivery_options`, `select_delivery_option` and `set_checkout_destination` take what you say in the chat. An account can pick a saved place from `list_saved_addresses` and ask for the welcome offer with `apply_welcome_offer`.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call prepare_payment",
        text: "The assistant tells you the total and sends the one you confirmed. If the store's total differs, it answers `total_changed` and makes no payment page.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /sessions (hosted)",
        text: "The store asks Adyen for a hosted payment page for that total. Nothing is charged yet.",
      },
      {
        from: "store",
        to: "host",
        label: "The payment link",
        text: "`action_required` with an https link to Adyen's page, good for twenty minutes. Asking again gives the same link.",
        reply: true,
      },
      {
        from: "you",
        to: "adyen",
        label: "Pay on Adyen's page",
        text: "You open the link and pay there yourself. No card number goes through the chat.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Authorised",
        text: "The store reads the result from Adyen when you come back, and from the webhook, checked against its HMAC signature.",
        reply: true,
      },
      {
        from: "host",
        to: "store",
        label: "tools/call get_checkout_status",
        text: "`payment_confirmed`, with the order. The order's pieces have left the cart, and what you added while paying is still there.",
      },
    ],
    notes: [
      {
        id: "sign-in",
        title: "When a tool needs your account",
        body: [
          '`start_sign_in` and the tools that read your account answer a guest with a sign-in request. It names `resource_metadata`, the document that says who protects `/mcp`, and the scopes to ask for. Most clients get it as HTTP `401` with `WWW-Authenticate`; a host such as ChatGPT gets a tool error with `_meta["mcp/www_authenticate"]`.',
          "The assistant then runs OAuth with PKCE S256 and you sign in on the store's page, where you choose what it may do and set a budget if it asks to pay. No tool takes a password or a code. Your bag follows you into your account.",
        ],
      },
      {
        id: "saved-card-handler",
        title: "Paying with your saved card",
        body: [
          "A signed-in assistant can also pay in the chat. Its checkout lists the cards saved in your account, by brand, last four digits and expiry, and `complete_checkout` names one. The store charges it on Adyen as a merchant-initiated payment (`ContAuth`, `UnscheduledCardOnFile`). The tool is marked destructive, so a host may ask you to confirm first.",
          "This needs the `ucp:pay` scope and a total inside what is left of the budget, shown as `agent_budget`: `spend_limit`, `spent`, `remaining` and `manage_url`. Over the budget the answer is `requires_escalation` with two links. At `continue_url` you pay yourself, and at `manage_url` you raise the budget after your password or a passkey.",
          "The UCP profile at `/.well-known/ucp` declares this handler as `com.payments-playground.saved_card`. Its instruments are aliases, and the Adyen token never leaves the store.",
        ],
      },
      {
        id: "network-token-handler",
        title: "Retired: payment handler network_token",
        body: [
          "An agent can no longer bring a card of its own. A client that still sends a `network_token` instrument gets `400 network_token_retired`: nothing is charged, the checkout is unchanged, and no other card is used in its place. The handler's schema address answers `410`.",
          "The checkout steps above replace it, from `begin_checkout` to `prepare_payment`.",
        ],
      },
      {
        id: "widgets",
        title: "The store in the chat",
        body: [
          "In ChatGPT the carousel and the bag work as a small shop: you search, pick a colour and a size, change quantities and check out with taps, or you ask the assistant to do it. The widget tells the assistant what changed, so the chat keeps one cart.",
          "The widget runs in a sandboxed frame that loads images from this store and nothing else. It cannot read a card or enter a new one, pay with a card the checkout did not list, or raise its own budget.",
        ],
      },
      {
        id: "connect",
        title: "Connect ChatGPT",
        body: [
          "Add a custom MCP server with this store's `/mcp` address, which the Agents page shows with a copy button. In `chatgpt.com/plugins`, click `+` and choose Add custom MCP server, or look in Settings under Apps & Connectors, Advanced, Developer mode. Connecting and shopping need no sign-in.",
          "After a store update, use Refresh on that connector so ChatGPT reads the new tools.",
        ],
      },
      {
        id: "code-mode",
        title: "Code Mode",
        body: [
          "At `/mcp/code` the same tools sit behind two: `search` and `execute`. The assistant writes one short JavaScript function that does several steps, for example find a linen shirt, keep the first size in stock and start the checkout, and only the function's result comes back. It saves the assistant a round trip and a full answer to read at every step.",
          "The store runs that code in a sealed box, QuickJS compiled to WebAssembly. The box has no network, no files, no timers and no secrets. Each `codemode` call leaves it as an ordinary `tools/call` with the assistant's own identity, and the store adds the token on the way out. A run gets half a second of its own computing, 10 seconds in all, 32 MB of memory and 20 store calls, and an address gets 10 runs a minute.",
          "No payment runs in code: `complete_checkout` is refused inside it and stays one direct call on `/mcp`. `/mcp/code` always asks who is calling, with your sign-in or an agent's Poppy session. To watch it locally, run `bun scripts/pap-agent.ts --auto-consent --code-mode`.",
        ],
      },
      {
        title: "What your assistant needs",
        body: [
          "Remote MCP over Streamable HTTP is enough to shop as a guest. To act for your account it needs OAuth from the store's sign-in request and a callback your browser can reach. A host without one uses the device code at `/device`.",
          "Any MCP client may register itself at `/oauth/register` (RFC 7591) and get a public `client_id` with no secret; PKCE proves its sign-in.",
        ],
      },
    ],
    tries: [TOOLS_LIST, AUTH_SERVER],
    channels: ["mcp", "oauth", "adyen"],
  },
  {
    slug: "poppy",
    title: "Poppy (PAP 1.0)",
    short: "How an agent with its own identity proves who it is and gets your permission.",
    compare: {
      drives: "An agent that has its own identity, such as one you build.",
      signIn: "On the store's consent page, where you read the agent's name and set its budget.",
      payment: "As on the MCP app: a link to Adyen's page, or your saved card inside the budget.",
    },
    intro:
      "PAP 1.0, Poppy for short, is how an agent tells a store who it is. Its `client_id` is a URL on its own site. The store reads the agent's name and public keys there, and the agent signs each token request with its private key, so nobody else can sign in under its name.",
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
        text: "The store's PAP document: where to sign in, the MCP and OpenAPI interfaces, each scope and what still works without it, and the tasks endpoint.",
      },
      {
        from: "agent",
        to: "store",
        label: "GET /oauth/authorize",
        text: "The agent opens the sign-in in your browser with its `client_id` URL, the scopes it wants and a PKCE S256 challenge. A PAP agent must name its scopes.",
      },
      {
        from: "store",
        to: "site",
        label: "GET client_id document",
        text: "The store reads the agent's name, redirect URIs and `jwks_uri` from that URL. It fetches only public addresses.",
      },
      {
        from: "store",
        to: "you",
        label: "Consent page",
        text: "You sign in, see the agent's name and what it may do, choose a budget, then Allow or Deny.",
      },
      {
        from: "you",
        to: "agent",
        label: "Redirect with a code",
        text: "Your browser goes back to the agent's redirect URI with a one-time code.",
      },
      {
        from: "agent",
        to: "store",
        label: "POST /oauth/token",
        text: "The agent trades the code for tokens. It sends the PKCE verifier and a short JWT signed with its private key (`private_key_jwt`).",
      },
      {
        from: "store",
        to: "site",
        label: "GET jwks_uri",
        text: "The store checks the signature against the agent's published keys and refuses an assertion it has already seen.",
      },
      {
        from: "store",
        to: "agent",
        label: "Access and refresh tokens",
        text: "They carry only what you allowed. You can lower the budget or disconnect the agent from your account at any time.",
        reply: true,
      },
      {
        from: "agent",
        to: "store",
        label: "GET /poppy/tasks",
        text: "What agents cannot do here (create an account, save a card, change a budget, refunds) and the way around it when there is one. `POST /poppy/feedback` reports a task that failed.",
      },
    ],
    notes: [
      {
        id: "today",
        title: "Who uses it here today",
        body: [
          "Lune, the store's own chat, is a Poppy agent. It shops over the store's MCP server as a guest with a Poppy session, and once you connect it, with a grant your account page lists.",
          "Code Mode asks who is calling: `/mcp/code` takes your sign-in or a Poppy session, and answers `401` without one.",
          "ChatGPT does not use Poppy. It connects to `/mcp` as a guest and signs in with plain MCP OAuth. A browser agent does not use it either, since it works with the page's WebMCP tools.",
        ],
      },
      {
        id: "build",
        title: "Use it with your own agent",
        body: [
          "Publish a small JSON document at a URL you control, with the agent's name, its redirect URIs and a `jwks_uri` for its public keys. That URL is the agent's `client_id`. Read `/.well-known/poppy.json` here, then follow the steps above.",
          "To watch one run on a local copy of the store, `bun scripts/pap-agent.ts --auto-consent` signs in a test agent and shops with it.",
        ],
      },
      {
        title: "Saying who you are without a sign-in",
        body: [
          "A signed `Poppy-Session` header names the agent and its user without signing you in. `/mcp` serves any guest and does not need one. `/mcp/code` accepts it in place of a sign-in.",
        ],
      },
      {
        title: "Agents without a browser",
        body: [
          "An agent that cannot receive the redirect asks `/oauth/device_authorization` for an 8-letter code and shows it to you. You type it at `/device`, see the same consent page, and the agent picks up its tokens by asking `/oauth/token` every 5 seconds. The code lasts 10 minutes.",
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
