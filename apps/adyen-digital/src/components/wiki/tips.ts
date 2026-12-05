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
  /** The topline. Several lines are several ideas in one line's room: each flips to the next
   *  (owner, 2026-11-29). */
  title: string[];
  /** A second line under the title: the joke the owner asked to keep. */
  aside?: string;
  /** What every reader sees: nothing when the title says it all, two short paragraphs at most,
   *  and what they copy. */
  body: TipBlock[];
  /** Detail a reader opens when they need it, so the tip itself stays short. */
  more?: { label: string; body: TipBlock[] };
  links: TipLink[];
  /** How the tip's card moves when it becomes the one being read: it does what its title says. */
  lift?: "levitates" | "rises";
  /** A small drawing in the tip's corner: tip 04's caption, tip 08's sage. */
  mark?: "sage" | "gap";
  /** How the title is set. "terminal" is monospace behind a prompt, written a character at a
   *  time, the way an agent writes (owner, 2026-11-29). */
  look?: "terminal";
};

export const TIPS_TITLE = "Implementation tips";

export const TIPS: readonly Tip[] = [
  {
    id: "github",
    title: ["Start on GitHub."],
    body: [],
    links: [
      { label: "Adyen on GitHub", href: "https://github.com/Adyen" },
      { label: "API Explorer", href: "https://docs.adyen.com/api-explorer/" },
      {
        label: "Adyen APIs on Postman",
        href: "https://www.postman.com/adyendev/adyen-apis/collection/25716737-46ad970e-dc9e-4246-bac2-769c6083e7b5",
      },
    ],
  },
  {
    id: "standard",
    title: ["One API call", "One DOM element", "One webhook endpoint", "+200 payment methods"],
    body: [],
    links: [
      {
        label: "Build your integration",
        href: "https://docs.adyen.com/online-payments/build-your-integration",
      },
      { label: "The standard integration", href: "https://docs.adyen.com/standard" },
      { label: "Plugins", href: "https://docs.adyen.com/plugins/" },
    ],
  },
  {
    id: "best-practices",
    title: ["Build it with elegance."],
    body: ["The web best practices keep your integration secure, fast and compliant."],
    links: [
      {
        label: "Web best practices",
        href: "https://docs.adyen.com/standard/integration/drop-in/best-practices",
      },
      // The suite's own styling workbench (owner, 2026-11-29), the header's "Styling & CSS".
      { label: "Styling playground", href: "https://styling.payments-playground.com/" },
    ],
  },
  {
    id: "csp",
    title: ["Mind your CSP."],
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
    mark: "gap",
  },
  {
    id: "go-live",
    title: ["Go live, tranquille."],
    body: ["Walk the go-live checklist with your team."],
    links: [
      {
        label: "Go-live checklist",
        href: "https://docs.adyen.com/online-payments/go-live-checklist/",
      },
    ],
  },
  {
    id: "accessibility",
    title: ["Let's celebrate every shopper!"],
    body: ["Accessibility is now enforced by compliance and law in many countries."],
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
    body: [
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
    title: ["OAuth and HMAC, we shall."],
    aside: "Levitate, this card does.",
    body: [
      "OAuth 2.0 tells you the caller is Adyen, and the HMAC signature tells you nobody changed the message.",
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
    mark: "sage",
  },
  {
    id: "regions",
    title: ["Server-to-server latency first."],
    body: [
      "Keep your back end close to ours. In production you reach one region with one prefix: find it in your Customer Area → Developers → API URLs.",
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
    look: "terminal",
  },
];

/** The owner's note, in his voice, his name after his words (2026-11-29). What he says about
 *  agents is a quote with one link; security comes after it, its links behind a disclosure. */
export const OWNER_NOTE = {
  title: "A word on coding agents",
  signature: "@Oualid",
  quote:
    "Coding agents like to close a task fast. When they lack context they guess, and a guessed business rule fails in silence. My take is to start from one of our official examples and build from there.",
  examples: { label: "adyen-examples on GitHub", href: "https://github.com/adyen-examples" },
  security: "Follow OWASP as closely as you can, and automate a weekly security watch.",
  beyond: {
    label: "Security: go beyond",
    links: [
      { label: "OWASP Top 10 (2025)", href: "https://top10.owasp.org/2025/" },
      { label: "OWASP API Security", href: "https://api-security.owasp.org/" },
      {
        label: "OWASP GenAI: LLM Top 10",
        href: "https://genai.owasp.org/resource/owasp-genai-llm-top-10-2026/",
      },
    ],
  },
} as const;

/** What the owner reads every week; listed after the OWASP links, behind the same disclosure. */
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
  "styling.payments-playground.com",
  "thehackernews.com",
  "therecord.media",
  "top10.owasp.org",
  "www.bleepingcomputer.com",
  "www.cert.cyber.gouv.fr",
  "www.csoonline.com",
  "www.darkreading.com",
  "www.postman.com",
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
    ...TIPS.flatMap((tip) => tip.links),
    OWNER_NOTE.examples,
    ...OWNER_NOTE.beyond.links,
    ...SECURITY_WATCH,
  ];
}
