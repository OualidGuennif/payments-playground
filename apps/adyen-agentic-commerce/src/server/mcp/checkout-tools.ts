// Spec: knowledge/components/conversational-checkout.md
// The remote MCP's side of the conversational checkout: the shared steps under the shared names
// (lib/conversation.ts), and the two tools where this channel differs from the page's, which is
// how a shopper proves who they are. Here that is the connection's OAuth token and nothing else:
// no cookie, no id, no email is read as a sign-in.
import { STEP_TOOLS, stepOutputSchema } from "../../lib/conversation";
import { type Caller, runStep } from "../commerce/conversation";
import { get } from "../core/db";
import { config } from "../core/config";
import { trace } from "../core/trace";
import { isRecord } from "../core/util";
import type { Checkout } from "../commerce/model";
import type { Auth } from "../oauth/oauth";
import { allows, type Scope } from "../oauth/scopes";
import { IdentityRequired, type OpResult, ScopeError } from "../ucp/ucp";

export const CHECKOUT_SCOPE: Scope = "dev.ucp.shopping.checkout:manage";

const SCHEMES = [{ type: "noauth" }, { type: "oauth2", scopes: [CHECKOUT_SCOPE] }] as const;

const META = {
  type: "object",
  description:
    "Request metadata (optional). idempotency-key: a fresh UUID for each attempt, a retry after an answer included; the same one again only when no answer came.",
  properties: { "idempotency-key": { type: "string", format: "uuid" } },
};

// What this channel adds to begin_checkout: where the lines come from, since a remote agent has
// no page bag. A cart made with create_cart, or the lines themselves.
const BEGIN_EXTRA = {
  cart_id: {
    type: "string",
    description: "A cart made with create_cart: the checkout takes its lines.",
  },
  line_items: {
    type: "array",
    description:
      "Or the lines themselves: catalogue variant ids, each with a quantity from 1 to 10.",
    items: {
      type: "object",
      required: ["item"],
      properties: {
        item: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
        quantity: { type: "integer", minimum: 1, maximum: 10 },
      },
    },
  },
};

const annotations = (readOnly: boolean, opens = false) => ({
  readOnlyHint: readOnly,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: opens,
});

const described = <T extends { name: string }>(tool: T) => ({
  ...tool,
  securitySchemes: SCHEMES,
  _meta: { securitySchemes: SCHEMES },
});

const STEP_DESCRIPTORS = STEP_TOOLS.map((t) => {
  const schema = t.inputSchema as { properties: Record<string, unknown> };
  return described({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: {
      ...t.inputSchema,
      properties: {
        ...schema.properties,
        ...(t.name === "begin_checkout" ? BEGIN_EXTRA : {}),
        meta: META,
      },
    },
    outputSchema: stepOutputSchema(t.name),
    // prepare_payment asks Adyen for a page; it charges nothing.
    annotations: annotations(t.readOnly, t.name === "prepare_payment"),
  });
});

const NEXT = { type: "string" };
const ACTION = {
  type: "object",
  properties: {
    type: { type: "string" },
    url: { type: "string", format: "uri" },
  },
  required: ["type"],
  additionalProperties: false,
};

export const SIGN_IN_TOOL = described({
  name: "start_sign_in",
  title: "Sign in to Atelier Velune",
  description:
    "Start the shopper's sign-in to their Atelier Velune account, only when they chose to sign in. Signed out, the answer is the host's own sign-in step (OAuth): let it run, never ask for a password or a code in chat. Signed in already, it says so. Then call begin_checkout with mode account. A guest checkout never needs it.",
  inputSchema: { type: "object", properties: { meta: META }, additionalProperties: false },
  outputSchema: {
    type: "object",
    properties: { signed_in: { const: true }, next_action: ACTION, next: NEXT },
    required: ["signed_in", "next_action", "next"],
    additionalProperties: false,
  },
  annotations: annotations(true),
});

export const SIGN_UP_TOOL = described({
  name: "start_sign_up",
  title: "Create an Atelier Velune account",
  description:
    "Give the shopper the page where they create their Atelier Velune account, only when they chose to. They open the url themselves and type there; no tool takes a name, a password or a code. With checkout_id the page goes on to that checkout afterwards. Back in the chat, call start_sign_in, then begin_checkout with mode account. They may still continue as a guest instead.",
  inputSchema: {
    type: "object",
    properties: {
      checkout_id: {
        type: "string",
        description: "The guest checkout to carry on with after the account is created.",
      },
      meta: META,
    },
    additionalProperties: false,
  },
  outputSchema: {
    type: "object",
    properties: {
      signed_in: { type: "boolean" },
      next_action: ACTION,
      resumes: { type: "string" },
      next: NEXT,
    },
    required: ["signed_in", "next_action", "next"],
    additionalProperties: false,
  },
  annotations: annotations(true, true),
});

/** What tools/list adds for the conversational checkout. */
export const CHECKOUT_TOOLS = [...STEP_DESCRIPTORS, SIGN_IN_TOOL, SIGN_UP_TOOL];

const NAMES = new Set(CHECKOUT_TOOLS.map((t) => t.name));
export const isCheckoutTool = (name: string): boolean => NAMES.has(name);

// The steps that change something: a retry under the same idempotency-key gets the first answer.
export const CHECKOUT_MUTATIONS: ReadonlySet<string> = new Set(
  STEP_TOOLS.filter((t) => !t.readOnly).map((t) => t.name),
);

// The tools whose arguments are a contact or an address: a trace and a stored idempotency hash
// keep their field names only (protocol.ts).
export const PERSONAL_TOOLS: ReadonlySet<string> = new Set([
  "set_checkout_contact",
  "set_checkout_destination",
]);

const signIn = (auth: Auth | undefined): OpResult => {
  // The challenge is the whole answer signed out: the host turns it into its own sign-in step.
  if (!auth)
    throw new IdentityRequired(
      CHECKOUT_SCOPE,
      "Sign in to Atelier Velune to check out with your account",
    );
  return {
    status: 200,
    body: {
      signed_in: true,
      next_action: { type: "none" },
      next: "The shopper is signed in. Call begin_checkout with mode account.",
    },
  };
};

function signUp(args: Record<string, unknown>, auth: Auth | undefined): OpResult {
  const origin = config().publicOrigin;
  if (auth)
    return {
      status: 200,
      body: {
        signed_in: true,
        next_action: { type: "none" },
        next: "The shopper already has an account and is signed in. Call begin_checkout with mode account.",
      },
    };
  // Only a guest's own draft made on this channel is carried: its id is the one thing the link
  // holds, and the page checks it again (a dead or foreign one lands on the bag).
  const id = typeof args.checkout_id === "string" ? args.checkout_id : undefined;
  const checkout =
    id && /^chk_[A-Za-z0-9_-]+$/.test(id) ? get<Checkout>("checkouts", id) : undefined;
  const carried =
    checkout && !checkout.customerId && !checkout.clientId && checkout.channel !== "web"
      ? checkout.id
      : undefined;
  const resumes = carried ? `/checkout/${carried}` : "/cart";
  trace({
    channel: "mcp",
    actor: "guest",
    method: "STEP",
    path: "start_sign_up",
    status: 200,
    ref: carried ?? null,
    detail: { carried: Boolean(carried) },
  });
  return {
    status: 200,
    body: {
      signed_in: false,
      next_action: {
        type: "open_sign_up_page",
        url: `${origin}/sign-up?next=${encodeURIComponent(resumes)}`,
      },
      resumes,
      next: "Give the shopper this link: they create the account on that page, never in chat. It does not say they did. When they are back, call start_sign_in, then begin_checkout with mode account and the same checkout_id. They may also go on as a guest.",
    },
  };
}

/** Runs one of this file's tools for a connection: its token, or none. */
export async function runCheckoutTool(
  name: string,
  args: Record<string, unknown>,
  auth: Auth | undefined,
): Promise<OpResult> {
  // A token that is present must allow checkouts, as for UCP's own checkout operations.
  if (auth && !allows(auth.token.scopes, CHECKOUT_SCOPE)) throw new ScopeError(CHECKOUT_SCOPE);
  const { meta: _meta, ...input } = args;
  if (name === SIGN_IN_TOOL.name) return signIn(auth);
  if (name === SIGN_UP_TOOL.name) return signUp(input, auth);
  const caller: Caller = { via: "mcp", auth };
  const answer = await runStep(caller, name, input);
  // An account's checkout asked for with no token: the host's sign-in step, not a tool answer.
  if (answer.status === 401 && isRecord(answer.body) && "error" in answer.body)
    throw new IdentityRequired(CHECKOUT_SCOPE, answer.body.error.message);
  return answer;
}
