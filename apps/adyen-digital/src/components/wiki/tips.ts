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
  /** The topline, one idea per line (owner, 2026-11-29). */
  title: string[];
  /** A second line under the title: the joke the owner asked to keep. */
  aside?: string;
  /** What every reader sees: two short paragraphs at most, and what they copy. */
  body: TipBlock[];
  /** Detail a reader opens when they need it, so the tip itself stays short. */
  more?: { label: string; body: TipBlock[] };
  /** A second entry under the same number, for readers on another path. */
  also?: { tag: string; title: string; body: string; links: TipLink[] };
  links: TipLink[];
  /** How the tip's card moves when it becomes the one being read: it does what its title says. */
  lift?: "levitates" | "rises";
};

export const TIPS_TITLE = "10 Implementation Journey tips";

export const TIPS: readonly Tip[] = [
  {
    id: "github",
    title: ["Start on GitHub."],
    body: [
      "Our SDKs and API libraries are open source, and our engineers answer issues fast.",
      "Keep the API Explorer open beside the code.",
    ],
    links: [
      { label: "Adyen on GitHub", href: "https://github.com/Adyen" },
      { label: "API Explorer", href: "https://docs.adyen.com/api-explorer/" },
    ],
  },
  {
    id: "standard",
    title: [
      "One API call",
      "One DOM element",
      "One listening webhook endpoint",
      "+200 payment methods",
    ],
    body: [
      "That is the Sessions flow with Drop-in. Make it your standard, and SDK and API updates stay light work for years.",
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
      body: "The plugins for Salesforce Commerce Cloud, Magento or SAP Commerce usually run the Advanced flow. Start from their docs.",
      links: [{ label: "Plugins", href: "https://docs.adyen.com/plugins/" }],
    },
  },
  {
    id: "best-practices",
    title: ["Build it with elegance."],
    body: [
      "The web best practices keep your integration secure, fast and compliant. Read them before your first line of code.",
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
    title: ["Mind your CSP.", "3DS will thank you."],
    body: [
      "The issuer's 3D Secure page opens in an iframe, and nobody can list every issuer's domain. Keep these four directives open.",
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
    title: ["Go live, tranquille."],
    body: [
      "Walk the go-live checklist line by line with your team, and go-live day is a quiet one.",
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
    title: ["Every shopper is welcome."],
    body: [
      "Accessibility is now the law in many countries. It is also what we want: a checkout every shopper can use.",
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
    title: ["Idempotency is consistency."],
    aside: "(I was searching for a word that rhymes.)",
    body: [
      "Send an Idempotency-Key with every capture, cancel and refund, and reuse it when you retry, so one refund never becomes two.",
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
    title: ["OAuth and HMAC, you shall."],
    aside: "Levitate, this card does.",
    body: [
      "OAuth 2.0 tells you the caller is Adyen, and the HMAC signature tells you nobody changed the message.",
      "Events can come twice, late or out of order: verify, store, answer, then update the order.",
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
    lift: "levitates",
  },
  {
    id: "regions",
    title: ["Server-to-server latency first,", "front-end polish second."],
    body: [
      "Keep your back end close to ours. In production you reach one region with one prefix: find it in your Customer Area under Developers, then API URLs.",
      {
        regions: [
          { code: "EU", name: "Europe, Middle East, Africa" },
          { code: "US", name: "North America" },
          { code: "NEA", name: "North-East Asia, Asia-Pacific" },
          { code: "AU", name: "Australia" },
          { code: "IN", name: "India" },
        ],
      },
      "Load Adyen Web from the same region as your API prefix.",
    ],
    more: {
      label: "Hosts and rules, region by region",
      body: [
        "NEA is mandatory for Japanese schemes when you process in Japan. For another region, ask Adyen Support to add its prefix.",
        "The region can also matter for your shopper data and your tokens, so ask your Adyen contact before you decide.",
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
        {
          label: "Live Checkout API: only the prefix changes",
          code: ["https://[prefix]-checkout-live.adyenpayments.com/checkout/[version]/[method]"],
        },
        "All of this is for production. On TEST, every endpoint and Adyen Web itself use test, in the EU.",
      ],
    },
    links: [
      {
        label: "Live endpoints",
        href: "https://docs.adyen.com/development-resources/live-endpoints#checkout-endpoints",
      },
    ],
  },
  {
    id: "mcp",
    title: ["By MCP you will rise."],
    body: [
      "Adyen's MCP server lets your LLM client call the Checkout and Management APIs in plain language. Start it on TEST with one command.",
      { label: "Terminal", code: ["npx -y @adyen/mcp --adyenApiKey=YOUR_TEST_API_KEY --env=TEST"] },
    ],
    links: [
      {
        label: "Adyen MCP server",
        href: "https://docs.adyen.com/development-resources/mcp-server",
      },
      { label: "adyen-mcp on GitHub", href: "https://github.com/Adyen/adyen-mcp" },
    ],
    lift: "rises",
  },
];

/** The owner's note, in his voice and signed by him (2026-11-29). */
export const OWNER_NOTE = {
  title: "A word on coding agents",
  body: [
    "Coding agents like to close a task fast. When they lack context they guess, and a guessed business rule fails in silence.",
    "My take: start from one of our official examples and build from there.",
    "Follow OWASP as closely as you can, and automate a weekly security watch.",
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
  watch: "What I read every week",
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

/** A tip's title as one sentence, for a screen reader and for a copy: lines without their own
 *  full stop are joined by a comma. */
export function titleText(lines: readonly string[]): string {
  return lines
    .map((line, index) => (index === lines.length - 1 || /[.,!?]$/.test(line) ? line : `${line},`))
    .join(" ");
}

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
