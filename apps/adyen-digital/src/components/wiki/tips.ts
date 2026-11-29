// Spec: knowledge/components/adyen-digital.md
// The wiki's ten implementation tips, the owner's signed note and his reading list (ADR-027), as
// data: the page only lays them out. The words are the owner's, tightened. Tip 09 names live
// hosts as text for a merchant to read; nothing here is called, and no link points at one.

export type TipLink = { label: string; href: string };

/** One block of a tip, in reading order. A plain string is a paragraph. */
export type TipBlock =
  | string
  /** Lines a reader copies: a header, a policy, a command, a URL shape. */
  | { code: string[]; label: string }
  | { regions: { code: string; name: string }[] }
  | { table: { caption: string; head: [string, string]; rows: [string, string][] } };

export type Tip = {
  id: string;
  title: string;
  /** A second line under the title: the joke the owner asked to keep. */
  aside?: string;
  body: TipBlock[];
  /** A second entry under the same number, for readers on another path. */
  also?: { tag: string; title: string; body: string; links: TipLink[] };
  links: TipLink[];
  /** The block rises and settles when it becomes the tip being read. */
  levitates?: true;
};

export const TIPS_TITLE = "10 Implementation Journey tips";

export const TIPS: readonly Tip[] = [
  {
    id: "github",
    title: "Start on GitHub.",
    body: [
      "Our SDKs and API libraries are open source. Read the code, and open an issue when something looks off: our engineering teams watch them and answer fast.",
      "Keep the API Explorer open beside it. Every endpoint, field and version is there.",
    ],
    links: [
      { label: "Adyen on GitHub", href: "https://github.com/Adyen" },
      { label: "API Explorer", href: "https://docs.adyen.com/api-explorer/" },
    ],
  },
  {
    id: "standard",
    title: "One call. One element. One webhook.",
    body: [
      "Make the Sessions flow with Drop-in your standard: one API call, one DOM element, one webhook listener, and more than 200 payment methods behind them.",
      "Your server sends one POST /sessions and Adyen Web runs the rest. The AUTHORISATION webhook settles the order, never the return page.",
      "One integration takes payments worldwide, and SDK and API updates stay light work for years. On the Sessions path, the standard integration docs show the whole implementation at a glance.",
    ],
    links: [
      {
        label: "Build your integration",
        href: "https://docs.adyen.com/online-payments/build-your-integration",
      },
      { label: "The standard integration", href: "https://docs.adyen.com/standard" },
    ],
    also: {
      tag: "2 bis",
      title: "On a commerce platform?",
      body: "Salesforce Commerce Cloud, Magento, SAP Commerce and the like: the plug-and-play plugins usually run the Advanced flow. Their docs are your entry point.",
      links: [{ label: "Plugins", href: "https://docs.adyen.com/plugins/" }],
    },
  },
  {
    id: "best-practices",
    title: "Build it the way we would.",
    body: [
      "The web best practices keep a standard integration secure, fast and compliant. Read them before your first line of code, and once more before go-live.",
    ],
    links: [
      {
        label: "Web best practices",
        href: "https://docs.adyen.com/standard/integration/drop-in/best-practices",
      },
    ],
  },
  {
    id: "csp",
    title: "Mind your CSP, or meet a blank 3DS page.",
    body: [
      "PCI DSS v4.0.1 asks you to control the scripts on your payment page, and a Content Security Policy is how most teams do it.",
      "It bites at go-live. Adyen Web shows the issuer's 3D Secure page inside an iframe, and nobody can list every issuer's domain. Keep at least these four directives open, or your shoppers get a blank 3DS page.",
      {
        label: "Content-Security-Policy, at minimum",
        code: ["frame-src *;", "img-src *;", "connect-src *;", "form-action *;"],
      },
    ],
    links: [
      {
        label: "Script security for ecommerce",
        href: "https://docs.adyen.com/development-resources/pci-dss-compliance-guide/script-security/",
      },
    ],
  },
  {
    id: "go-live",
    title: "Go live, tranquille.",
    body: [
      "The go-live checklist sums up what your organisation needs before the switch. Walk it line by line with your team, and go-live day is a quiet one.",
    ],
    links: [
      {
        label: "Go-live checklist",
        href: "https://docs.adyen.com/online-payments/go-live-checklist/",
      },
    ],
  },
  {
    id: "accessibility",
    title: "Checkout is for everyone.",
    body: [
      "Accessibility is now the law in many countries. It is also what we want: a checkout, and a global commerce, that every shopper can use.",
      "Our accessibility page tells you how to get there.",
    ],
    links: [
      {
        label: "Accessibility",
        href: "https://docs.adyen.com/online-payments/accessibility",
      },
    ],
  },
  {
    id: "idempotency",
    title: "Idempotency is consistency.",
    aside: "(I was searching for a word that rhymes.)",
    body: [
      "Networks fail in the middle of a request. Send an Idempotency-Key with every capture, cancel and refund, and reuse the same key when you retry.",
      "Adyen answers a repeat with its first response, so one refund never becomes two.",
      { label: "Request header", code: ["Idempotency-Key: <a UUID, the same one on the retry>"] },
    ],
    links: [
      {
        label: "API idempotency",
        href: "https://docs.adyen.com/development-resources/api-idempotency/",
      },
    ],
  },
  {
    id: "webhooks",
    title: "OAuth and HMAC, you shall.",
    aside: "Levitate, this card does.",
    body: [
      "A webhook endpoint is a public door. OAuth 2.0 tells you the caller is Adyen, and the HMAC signature tells you nobody changed the message on the way. Use both.",
      "Check the signature first, store the event, answer, then update the order. Events can come twice, late or out of order.",
    ],
    links: [
      {
        label: "Configure and manage webhooks",
        href: "https://docs.adyen.com/development-resources/webhooks/configure-and-manage",
      },
      {
        label: "Verify HMAC signatures",
        href: "https://docs.adyen.com/development-resources/webhooks/secure-webhooks",
      },
    ],
    levitates: true,
  },
  {
    id: "regions",
    title: "Server-to-server latency first, front-end polish second.",
    body: [
      "Keep your back end close to our servers. In production you reach one region by default, with one prefix: find it in your Customer Area under Developers, then API URLs.",
      "Need another region? Ask Adyen Support to add its prefix.",
      {
        regions: [
          { code: "EU", name: "Europe, the Middle East and Africa" },
          { code: "US", name: "North America" },
          {
            code: "NEA",
            name: "North-East Asia and Asia-Pacific; mandatory for Japanese schemes when you process in Japan",
          },
          { code: "AU", name: "Australia" },
          { code: "IN", name: "India" },
        ],
      },
      "The region you choose can also matter for your shopper data and your tokens. Ask your Adyen contact or Support before you decide.",
      "Then align the front end with the back end: a US prefix on the API goes with checkoutshopper-live-us for Adyen Web, and with the matching environment in its configuration.",
      {
        table: {
          caption: "Adyen Web, region by region",
          head: ["Environment", "Load Adyen Web from"],
          rows: [
            ["Test", "https://checkoutshopper-test.cdn.adyen.com"],
            ["Europe (EU) live", "https://checkoutshopper-live.cdn.adyen.com"],
            ["United States (US) live", "https://checkoutshopper-live-us.cdn.adyen.com"],
            ["Australia (AU) live", "https://checkoutshopper-live-au.cdn.adyen.com"],
            ["Northeast Asia (NEA) live", "https://checkoutshopper-live-nea.cdn.adyen.com"],
            ["India (IN) live", "https://checkoutshopper-live-in.cdn.adyen.com"],
          ],
        },
      },
      "On the API side the host always says live. Only the prefix changes.",
      {
        label: "Live Checkout API",
        code: ["https://[prefix]-checkout-live.adyenpayments.com/checkout/[version]/[method]"],
      },
      "All of this is for production. On TEST, every endpoint and Adyen Web itself use test, in the EU.",
    ],
    links: [
      {
        label: "Live endpoints",
        href: "https://docs.adyen.com/development-resources/live-endpoints#checkout-endpoints",
      },
    ],
  },
  {
    id: "mcp",
    title: "By MCP we will rise.",
    body: [
      "Adyen's MCP server lets your LLM client call our APIs in plain language: the Checkout API and the Management API today.",
      "Start it on TEST with one command.",
      { label: "Terminal", code: ["npx -y @adyen/mcp --adyenApiKey=YOUR_TEST_API_KEY --env=TEST"] },
    ],
    links: [
      {
        label: "Adyen MCP server",
        href: "https://docs.adyen.com/development-resources/mcp-server",
      },
      { label: "adyen-mcp on GitHub", href: "https://github.com/Adyen/adyen-mcp" },
    ],
  },
];

/** The owner's note, in his voice and signed by him (2026-11-29). */
export const OWNER_NOTE = {
  title: "A word on coding agents",
  body: [
    "Coding agents like to close a task fast. When they lack context they guess, and a guessed business rule fails in silence.",
    "My take: start from one of our official examples and build from there, never from a blank page.",
    "Follow the OWASP principles as closely as you can, and automate a weekly watch on security threats. Below is what I read.",
  ],
  links: [
    { label: "adyen-examples on GitHub", href: "https://github.com/adyen-examples" },
    { label: "OWASP Top 10 (2025)", href: "https://top10.owasp.org/2025/" },
    { label: "OWASP API Security", href: "https://api-security.owasp.org/" },
    {
      label: "OWASP GenAI: LLM Top 10",
      href: "https://genai.owasp.org/resource/owasp-genai-llm-top-10-2026/",
    },
  ],
  signature: "@Oualid",
} as const;

export const SECURITY_WATCH: readonly TipLink[] = [
  { label: "Cybernews", href: "https://cybernews.com/" },
  { label: "CERT-FR alerts", href: "https://www.cert.cyber.gouv.fr/alerte/" },
  { label: "The Hacker News", href: "https://thehackernews.com/" },
  { label: "Hacker News", href: "https://news.ycombinator.com/" },
  { label: "BleepingComputer", href: "https://www.bleepingcomputer.com/" },
  { label: "The Record", href: "https://therecord.media/" },
  { label: "SecurityWeek", href: "https://www.securityweek.com/" },
  { label: "Dark Reading", href: "https://www.darkreading.com/" },
  { label: "CSO Online", href: "https://www.csoonline.com/" },
  { label: "Krebs on Security", href: "https://krebsonsecurity.com/" },
  { label: "Schneier on Security", href: "https://www.schneier.com/" },
  { label: "ZATAZ", href: "https://www.zataz.com/" },
];

/** Every host the page links to. A new one is a reviewed change (ADR-027). */
export const TIP_LINK_HOSTS: readonly string[] = [
  "api-security.owasp.org",
  "cybernews.com",
  "docs.adyen.com",
  "genai.owasp.org",
  "github.com",
  "krebsonsecurity.com",
  "news.ycombinator.com",
  "thehackernews.com",
  "therecord.media",
  "top10.owasp.org",
  "www.bleepingcomputer.com",
  "www.cert.cyber.gouv.fr",
  "www.csoonline.com",
  "www.darkreading.com",
  "www.schneier.com",
  "www.securityweek.com",
  "www.zataz.com",
];

/** "03" for the third tip: the number on the tip and on the rail. */
export function tipNumber(index: number): string {
  return String(index + 1).padStart(2, "0");
}

/** Every link the page renders, for the test that pins their hosts. */
export function allTipLinks(): TipLink[] {
  return [
    ...TIPS.flatMap((tip) => [...tip.links, ...(tip.also?.links ?? [])]),
    ...OWNER_NOTE.links,
    ...SECURITY_WATCH,
  ];
}
