// Spec: knowledge/components/adyen-agentic-commerce.md
// The Docs pages as data: who talks to whom, in order, with the real endpoints of this store. The
// diagram and the text list both come from these steps, so they cannot disagree. `code` spans are
// written between backticks.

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

export type Doc = {
  slug: string;
  title: string;
  short: string;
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

export const OVERVIEW: Pick<Doc, "actors" | "steps"> = {
  actors: [
    { id: "you", label: "You" },
    { id: "agent", label: "AI agent" },
    { id: "store", label: "Atelier Velune" },
    { id: "adyen", label: "Adyen TEST" },
  ],
  steps: [
    {
      from: "you",
      to: "agent",
      label: "“Buy the linen shirt in M”",
      text: "You ask your assistant to shop. It has never seen this store before.",
    },
    {
      from: "agent",
      to: "store",
      label: "Discover",
      text: "It reads `/.well-known/poppy.json` and `/.well-known/ucp`: how to sign in, which tools exist, how payment works.",
    },
    {
      from: "agent",
      to: "you",
      label: "Sign in here",
      text: "It sends you to this store's sign-in. You see its name and what it asks for, choose a budget and allow it.",
    },
    {
      from: "agent",
      to: "store",
      label: "Search, checkout",
      text: "With the token it got, it calls `search_catalog`, then `create_checkout`. The store prices everything.",
    },
    {
      from: "agent",
      to: "store",
      label: "Complete with your saved card",
      text: "`complete_checkout` names one of your saved cards. The store checks the total fits the budget you set.",
    },
    {
      from: "store",
      to: "adyen",
      label: "POST /payments",
      text: "The store charges the card on Adyen TEST as a merchant-initiated payment. The agent never sees the card.",
    },
    {
      from: "adyen",
      to: "store",
      label: "Authorised",
      text: "Adyen answers at once; a webhook confirms it later, checked against its HMAC signature.",
      reply: true,
    },
    {
      from: "store",
      to: "agent",
      label: "Order placed",
      text: "The answer carries the order and what is left of the budget.",
      reply: true,
    },
    {
      from: "agent",
      to: "you",
      label: "“Done”",
      text: "Over budget, it would instead give you a link to pay yourself, or to raise its budget on your account page.",
      reply: true,
    },
  ],
};

export const DOCS: Doc[] = [
  {
    slug: "poppy",
    title: "Poppy (PAP 1.0)",
    short: "How an agent proves who it is and gets your permission.",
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
        title: "Shopping without signing you in",
        body: [
          "A PAP agent can also send a signed `Poppy-Session` header. With a valid one it may shop over `/mcp` as a guest: it builds a checkout, then hands it to you or prepares the payment page you open.",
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
  {
    slug: "mcp",
    title: "MCP",
    short: "The tool server a chat assistant such as ChatGPT connects to.",
    intro:
      "MCP is how chat assistants call tools on a remote server. This store's server is `/mcp`, over Streamable HTTP. An assistant connects and shops as a guest, with no sign-in; the store asks for your account only when a tool needs it: an order, or paying with your saved card.",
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
        text: "Each tool says who may call it in `securitySchemes`. Open to a guest: `search_catalog`, `lookup_catalog`, `get_product`, `create_cart`, `update_cart`, `create_checkout`, `get_checkout`, `update_checkout`, `complete_checkout` and `cancel_checkout`. `get_order` and `get_profile` always need your sign-in; they list `noauth` too, so that an assistant calls them and gets the store's request to sign in instead of stopping on its own.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call search_catalog",
        text: "Products with their colours, sizes and variant ids.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call create_checkout",
        text: "With line items. The answer names `continue_url`, where you can pay on Atelier Velune yourself, with any method and no sign-in in the chat.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call complete_checkout",
        text: "You ask to pay with your saved card instead. The guest has none: this step needs your account.",
      },
      {
        from: "store",
        to: "host",
        label: "Sign-in needed",
        text: 'The answer names `resource_metadata`, the document that says who protects `/mcp`, and the scopes to ask: HTTP `401` with `WWW-Authenticate` for most clients, a tool error with `_meta["mcp/www_authenticate"]` for a host such as ChatGPT. `get_order` answers the same way.',
        reply: true,
      },
      {
        from: "host",
        to: "store",
        label: "GET OAuth metadata",
        text: "`/.well-known/oauth-protected-resource/mcp`, then `/.well-known/oauth-authorization-server`: the sign-in and token endpoints.",
      },
      {
        from: "host",
        to: "you",
        label: "Sign in and allow",
        text: "OAuth with PKCE S256, as on the Poppy page. You choose what it may do, and a budget because it asks to pay. Your bag follows you into your account.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call complete_checkout (Bearer)",
        text: "Now with its token. The checkout lists your saved cards as instruments and `agent_budget`: limit, spent, remaining and `manage_url`. The store checks the total against what is left of the budget.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /payments",
        text: "A merchant-initiated payment with the stored card (`ContAuth`, `UnscheduledCardOnFile`).",
      },
      {
        from: "adyen",
        to: "store",
        label: "Authorised",
        text: "Adyen's answer. A refusal ends this attempt, not the checkout.",
        reply: true,
      },
      {
        from: "store",
        to: "host",
        label: "Order placed",
        text: "The order, and the budget after this charge.",
        reply: true,
      },
    ],
    notes: [
      {
        title: "When the budget is not enough",
        body: [
          "`complete_checkout` then answers `requires_escalation` with two links: `continue_url`, where you review and pay yourself, and `manage_url`, your account page at that agent, where you can raise its budget after confirming with your password or a passkey. The agent then completes again on the same sign-in.",
        ],
      },
      {
        title: "What your assistant needs",
        body: [
          "Remote MCP over Streamable HTTP is enough to shop as a guest. To act for your account: OAuth sign-in from the store's challenge, and a sign-in callback your browser can reach. A host without one uses the device code at `/device`.",
          "Any MCP client may register itself at `/oauth/register` (RFC 7591) and get a public `client_id` with no secret; PKCE proves its sign-in. A PAP agent uses its metadata URL as `client_id` instead and signs its token requests.",
        ],
      },
    ],
    tries: [TOOLS_LIST, AUTH_SERVER],
    channels: ["mcp", "oauth"],
  },
  {
    slug: "code-mode",
    title: "Code Mode",
    short: "The same tools, used by writing a few lines of code instead of one call at a time.",
    intro:
      "Normally an assistant calls one tool, reads the whole answer, then decides on the next call. With Code Mode, an idea from Cloudflare, it writes one short JavaScript function that does all the steps, and only the function's result comes back. The store runs that code in a locked box (QuickJS compiled to WebAssembly) at `/mcp/code`. The code can only reach the store's own tools, with the assistant's own sign-in, so it can do nothing the assistant could not already do one call at a time.",
    actors: [
      { id: "host", label: "Assistant" },
      { id: "store", label: "Atelier Velune" },
      { id: "box", label: "Sandbox" },
    ],
    steps: [
      {
        from: "host",
        to: "store",
        label: "POST /mcp/code tools/list",
        text: "Two tools come back instead of thirteen: `search` and `execute`. The description of `execute` includes a short TypeScript outline of every store tool, so the assistant knows what it can call.",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call search",
        text: 'Optional. The assistant sends a tiny function such as `async () => (await codemode.tools()).filter((t) => t.name.includes("checkout"))` to read just the tools it needs. Nothing is bought or changed.',
      },
      {
        from: "host",
        to: "store",
        label: "tools/call execute",
        text: "The assistant sends the whole job as one function: search for a linen shirt, keep the first size in stock, create the checkout, return its id and total.",
      },
      {
        from: "store",
        to: "box",
        label: "Run the code",
        text: "A fresh interpreter starts for this run only. It has no internet, no files, no timers and no secrets: just `codemode` and `console.log`.",
      },
      {
        from: "box",
        to: "store",
        label: "codemode.search_catalog(…)",
        text: "Each `codemode` call leaves the box through one door and becomes an ordinary `tools/call`, sent with the assistant's own token. Same permissions, budget, limits and log lines as on `/mcp`.",
      },
      {
        from: "store",
        to: "box",
        label: "Products",
        text: "The answer goes back into the code, not to the assistant. The code can filter it, compare sizes or loop, at no cost to the assistant's memory.",
        reply: true,
      },
      {
        from: "box",
        to: "store",
        label: "codemode.create_checkout(…)",
        text: "Up to 20 store calls per run. A refusal (a missing permission, a sold-out size) arrives in the code as an error it can catch.",
      },
      {
        from: "store",
        to: "host",
        label: "{ result, calls }",
        text: "Only the returned value comes back, cut at about 6,000 tokens, with the list of calls made and any log lines.",
        reply: true,
      },
      {
        from: "host",
        to: "store",
        label: "POST /mcp complete_checkout",
        text: "Paying never happens inside code. The assistant pays with one direct call on `/mcp`, the call assistants mark as one to confirm with you first.",
      },
    ],
    notes: [
      {
        title: "Why write code?",
        body: [
          "Each tool answer an assistant reads takes room in its memory and a round trip. Searching, picking a size and building a checkout is three calls and three full answers; in Code Mode it is one call and one small answer. The bigger the task, the bigger the saving.",
          "Assistants are also good at writing code, since they have read a great deal of it, so a short function is often a more natural way for them to plan several steps than a chain of separate calls.",
        ],
      },
      {
        title: "What the box cannot do",
        body: [
          "No network, files, timers or modules. At most half a second of its own computing, 10 seconds in all, 32 MB of memory and 20 store calls, and 10 runs a minute per address. The box runs inside the store's server, so these limits are what keeps one bad loop from slowing the shop for everyone. `complete_checkout` is refused inside it. A run that breaks a limit stops, and the next run starts from a fresh interpreter.",
          "The token never enters the box: the store adds it on the way out, as Cloudflare's own Code Mode does.",
        ],
      },
      {
        title: "Connect an assistant",
        body: [
          "Add `/mcp/code` on this store's address as a remote MCP server. Unlike `/mcp`, it always needs your sign-in: the first call answers `401` and points to `/.well-known/oauth-protected-resource/mcp/code`. A token asked for both resources works at both doors.",
          "To watch it run locally: `bun scripts/pap-agent.ts --auto-consent --code-mode` signs in a test PAP agent, builds a checkout in one `execute`, then hands the payment to you on `/mcp`.",
        ],
      },
    ],
    tries: [AUTH_SERVER],
    channels: ["mcp", "oauth"],
  },
  {
    slug: "webmcp",
    title: "WebMCP",
    short: "Tools this site offers to an agent running inside your browser.",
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
    slug: "ucp",
    title: "UCP",
    short: "The shopping API: catalogue, carts, checkouts, orders and payment handlers.",
    intro:
      "UCP is the shopping protocol itself. A profile says what the store supports; carts, checkouts and orders follow over REST at `/ucp/v1`, and the MCP tools run the same code. Payment goes through the handlers the profile declares.",
    actors: [
      { id: "agent", label: "Agent" },
      { id: "store", label: "Atelier Velune" },
      { id: "adyen", label: "Adyen TEST" },
      { id: "you", label: "You" },
    ],
    steps: [
      {
        from: "agent",
        to: "store",
        label: "GET /.well-known/ucp",
        text: "The profile: UCP version 2026-08-25, its capabilities and one payment handler, `saved_card`.",
      },
      {
        from: "agent",
        to: "store",
        label: "POST /checkout-sessions",
        text: "Line items with variant ids. The store prices them in EUR minor units and answers with a status.",
      },
      {
        from: "agent",
        to: "store",
        label: "PUT /checkout-sessions/{id}",
        text: "Changes lines or the buyer. With lines, a buyer email and payments configured, the status becomes `ready_for_complete`.",
      },
      {
        from: "agent",
        to: "store",
        label: "POST …/{id}/complete",
        text: "With an instrument: a saved card (signed in, `ucp:pay`). Or with none, to hand the checkout to you.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /payments",
        text: "The saved card is paid merchant-initiated.",
      },
      {
        from: "store",
        to: "agent",
        label: "completed or requires_escalation",
        text: "Completed with an order, or `requires_escalation` with a `continue_url` for you.",
        reply: true,
      },
      {
        from: "you",
        to: "store",
        label: "Open continue_url",
        text: "You review the checkout and pay with Drop-in. Your payment never counts against the agent's budget.",
      },
    ],
    notes: [
      {
        id: "saved-card-handler",
        title: "Payment handler saved_card",
        body: [
          "Declared as `com.payments-playground.saved_card`. Its instruments are aliases of the cards saved with Adyen by the account that approved the agent; the Adyen token never leaves the store. It needs the `ucp:pay` scope and a total within what is left of the agent's budget.",
          "A signed-in agent's checkout carries `agent_budget`: `spend_limit`, `spent`, `remaining` and `manage_url`. Over the limit the checkout is `requires_escalation`: you pay at `continue_url`, or raise the limit at `manage_url` with your password or a passkey, and the agent completes again.",
        ],
      },
      {
        id: "network-token-handler",
        title: "Retired: payment handler network_token",
        body: [
          "An agent can no longer bring its own card. A client that still sends a `network_token` instrument gets `400 network_token_retired`: nothing is charged, the checkout is unchanged, and no other card is used in its place. Its schema address answers `410`.",
          "Instead: the checkout steps (`begin_checkout` to `prepare_payment`) give the payment page you open, or the agent completes with no instrument and you pay at `continue_url`.",
        ],
      },
      {
        title: "Scopes",
        body: [
          "`dev.ucp.shopping.cart:manage` fills a cart, `dev.ucp.shopping.checkout:manage` checks out with your delivery address, `ucp:pay` pays with your saved card within the budget, `dev.ucp.shopping.order:read` reads the orders the agent placed, `profile` reads your name and email. Over REST the catalogue, carts and checkouts also work without a token; a token that is sent must carry the operation's scope, or the answer is `403` naming it.",
        ],
      },
    ],
    tries: [{ method: "GET", path: "/.well-known/ucp", label: "GET /.well-known/ucp" }],
    channels: ["ucp-rest"],
  },
  {
    slug: "adyen",
    title: "Adyen",
    short: "Which Adyen TEST calls run when you or an agent pays.",
    intro:
      "Every payment here runs on Adyen TEST, so no real money moves. The store calls Checkout API v72 from its server with its own key; your browser talks to Adyen only through Drop-in.",
    actors: [
      { id: "you", label: "You (Drop-in)" },
      { id: "store", label: "Atelier Velune" },
      { id: "adyen", label: "Adyen TEST" },
      { id: "agent", label: "Agent" },
    ],
    steps: [
      {
        from: "store",
        to: "adyen",
        label: "POST /sessions",
        text: "You pay, or save a card from your account: the store opens a Drop-in session. Saving a card is a zero-value check that stores it for later merchant-initiated payments.",
      },
      {
        from: "you",
        to: "adyen",
        label: "Card details",
        text: "Drop-in sends the card straight to Adyen. Its number never reaches the store.",
      },
      {
        from: "store",
        to: "adyen",
        label: "GET /sessions/{id}",
        text: "The session's result once Drop-in finishes.",
      },
      {
        from: "store",
        to: "adyen",
        label: "GET /storedPaymentMethods",
        text: "Your saved cards, by your shopper reference. Agents see only aliases of them.",
      },
      {
        from: "agent",
        to: "store",
        label: "complete_checkout",
        text: "An agent pays with one of your saved cards.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /payments",
        text: "`ContAuth` and `UnscheduledCardOnFile`: the shopper is not there, the card is on file.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Webhook AUTHORISATION",
        text: "Checked against its HMAC signature before it counts. It settles a payment whose answer was still pending.",
        reply: true,
      },
    ],
    notes: [
      {
        title: "What an order trusts",
        body: [
          "An order's state comes from Adyen's answers and HMAC-valid webhooks, never from the browser. A refused payment ends that attempt; the checkout stays open for another.",
        ],
      },
    ],
    tries: [],
    channels: ["adyen", "webhook"],
  },
  {
    slug: "chatgpt",
    title: "ChatGPT app",
    short:
      "The store's carousel and bag inside the conversation: tap to shop, or ask the assistant.",
    intro:
      "Hosts that show MCP Apps, ChatGPT among them, draw this store's own carousel and bag in the chat. You shop in them with a tap, or ask the assistant in the chat to shop for you. Browsing and the bag need no sign-in; paying in the chat needs yours and stays within your budget, and the widget never sees your card.",
    actors: [
      { id: "you", label: "You" },
      { id: "host", label: "ChatGPT" },
      { id: "widget", label: "Store widget" },
      { id: "store", label: "Atelier Velune" },
      { id: "adyen", label: "Adyen TEST" },
    ],
    steps: [
      {
        from: "you",
        to: "host",
        label: "Find me a trench coat",
        text: "You ask in the chat, after connecting the store once (below).",
      },
      {
        from: "host",
        to: "store",
        label: "tools/call search_catalog",
        text: "As a guest, or with your token once you signed in. The tool's `_meta.ui.resourceUri` names `ui://widget/product-carousel-v2.html`.",
      },
      {
        from: "store",
        to: "host",
        label: "UCP products",
        text: "The same UCP answer every agent gets, in `structuredContent`.",
        reply: true,
      },
      {
        from: "host",
        to: "store",
        label: "resources/read",
        text: "The carousel's page, `text/html;profile=mcp-app`. ChatGPT runs it in a sandboxed frame that may load images from this store and nothing else.",
      },
      {
        from: "host",
        to: "widget",
        label: "tool-result",
        text: "The carousel shows the products with their colours and sizes.",
      },
      {
        from: "you",
        to: "widget",
        label: "Add to bag",
        text: "You pick a colour and a size and tap Add to bag.",
      },
      {
        from: "widget",
        to: "host",
        label: "tools/call create_cart",
        text: "The widget holds no token: it asks ChatGPT to run the tool, on the same sign-in and with the same checks as when the assistant calls it.",
      },
      {
        from: "host",
        to: "store",
        label: "create_cart, then create_checkout",
        text: "Checkout lists the cards saved in your account that this assistant may use: brand, last four digits and expiry only.",
      },
      {
        from: "widget",
        to: "host",
        label: "tools/call complete_checkout",
        text: "You tap Pay. `complete_checkout` is marked destructive, so ChatGPT may ask you to confirm before it runs.",
      },
      {
        from: "store",
        to: "adyen",
        label: "POST /payments (stored card)",
        text: "Within the budget you set when connecting; over it, the bag offers to approve on the store or raise the budget there.",
      },
      {
        from: "adyen",
        to: "store",
        label: "Authorised",
        text: "Adyen TEST answers; no real money moves.",
        reply: true,
      },
      {
        from: "host",
        to: "widget",
        label: "Paid, order placed",
        text: "The bag shows the order with a link to it on this store.",
        reply: true,
      },
    ],
    notes: [
      {
        title: "Shopping in the widget",
        body: [
          "The carousel and the bag are a small shop. Search, page through, pick colour and size, change quantities, check out and pay, all in the widget. It tells the assistant what changed, so the chat keeps the same cart.",
          "To let the assistant do it instead, ask in the chat: it calls the same tools, with the same sign-in and checks. The widget's buttons never write in the chat.",
        ],
      },
      {
        id: "connect",
        title: "Connect ChatGPT",
        body: [
          "To get the carousel, bag and built-in stylist instructions in ChatGPT right away, add a custom MCP server with this store's `/mcp` address (on the Agents page). Connecting and shopping need no sign-in. In `chatgpt.com/plugins`, click `+` and choose Add custom MCP server (or look in Settings, Apps & Connectors, Advanced and Developer mode). Use Refresh on that connector after store updates.",
          "To pay, either open the checkout link and pay on Atelier Velune, or ask to pay with your saved card: ChatGPT then shows the store's sign-in, where you keep Pay with your saved card and set a budget above what you will buy. Saving a test card in your account under Payment methods lets the bag pay directly in chat.",
        ],
      },
      {
        title: "What the widget cannot do",
        body: [
          "Read your card, enter a new one, or pay with a card the checkout did not list. Raise its own budget: over it, the store's own page asks for your password or a passkey. Reach any site but this store.",
        ],
      },
      {
        id: "plugin",
        title: "The plugin package",
        body: [
          "`atelier-velune-plugin.zip` holds `plugin.json`, `mcp.json` (with the Agent Plugins `$schema`, this store's `/mcp` address and OpenAI `mixed` access: public tools, and OAuth with CIMD where one needs your account), the personal-stylist skill and icons. Use it on `platform.openai.com/plugins` (With MCP, then MCPs -> Connect) or install it in Codex; importing a ZIP directly in `chatgpt.com/plugins` loads only the skill without connecting MCP.",
        ],
      },
    ],
    tries: [TOOLS_LIST],
    channels: ["mcp"],
  },
];

export const docBySlug = (slug: string) => DOCS.find((d) => d.slug === slug);
