// Spec: knowledge/components/conversational-checkout.md
// The conversational checkout's contract, shared by its two adapters (the remote MCP and the
// page's WebMCP tools): the same names, descriptions and input schemas, and one answer shape. It
// holds no rule and no secret: the steps themselves run on the server
// (src/server/commerce/conversation.ts).

export type JsonSchema = Record<string, unknown>;

export const STATUSES = [
  "unpaid",
  "action_required",
  "payment_pending",
  "payment_confirmed",
  "expired",
  "canceled",
] as const;
export type Status = (typeof STATUSES)[number];

export const STEPS = ["contact", "delivery", "destination", "review", "payment", "done"] as const;
export type Step = (typeof STEPS)[number];

export const MODES = ["guest", "account"] as const;
export type Mode = (typeof MODES)[number];

export type NextAction = {
  type:
    | "collect_contact"
    | "choose_delivery"
    | "collect_destination"
    | "confirm_total"
    | "open_payment_page"
    | "wait_for_payment"
    | "sign_in"
    | "none";
  url?: string;
  expires_at?: string;
};

// What every step answers. A contact is masked and a destination has no street: the conversation
// reads back enough to confirm, never the values themselves.
export type View = {
  checkout_id: string;
  revision: string;
  status: Status;
  step: Step;
  mode: Mode;
  signed_in: boolean;
  missing: string[];
  contact: { first_name?: string; last_name?: string; email?: string; phone?: string };
  destination?: { postal_code: string; city: string; country: string };
  delivery?: { option_id: string; label: string; amount: number; estimate: string };
  items: {
    variant_id: string;
    title: string;
    quantity: number;
    unit_amount: number;
    amount: number;
  }[];
  totals: { currency: string; subtotal: number; discount: number; delivery: number; total: number };
  next_action: NextAction;
  order?: { id: string; status: "authorised" };
  expires_at: string;
};

export type DeliveryOption = {
  id: string;
  label: string;
  requires_address: boolean;
  amount: number;
  estimate: string;
};

// The list's own answer, kept short for a browser agent's output budget: what the options share
// is said once, and the checkout is named by its id and revision instead of shown again.
export type OptionsAnswer = {
  checkout_id: string;
  revision: string;
  currency: string;
  valid_until: string;
  selected?: string;
  options: DeliveryOption[];
};

export const ERROR_CODES = [
  "checkout_mode_required",
  "sign_in_required",
  "not_found",
  "missing_contact",
  "invalid_contact",
  "invalid_destination",
  "unsupported_country",
  "delivery_option_unavailable",
  "stale_revision",
  "total_changed",
  "checkout_expired",
  "checkout_not_editable",
  "payment_pending",
  "empty_checkout",
  "payments_unavailable",
  "invalid_request",
  // The page's tool could not reach the store: nothing is known to have changed.
  "store_unavailable",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export type FieldProblem = {
  field: string;
  problem: "required" | "invalid" | "too_long" | "fixed";
};

export type StepError = {
  error: {
    code: ErrorCode;
    message: string;
    fields?: FieldProblem[];
    // checkout_mode_required only: what to ask the shopper, once.
    choices?: ("sign_in" | "sign_up" | "guest")[];
  };
  checkout?: View;
};
export type StepAnswer = { checkout: View } | OptionsAnswer | StepError;

export type ToolContract = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  readOnly: boolean;
};

const CHECKOUT_ID = {
  type: "string",
  description: "The checkout_id from begin_checkout.",
};
const REVISION = {
  type: "string",
  description: "The revision from the latest answer about this checkout.",
};
const input = (properties: Record<string, JsonSchema>, required: string[]): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

// The steps both channels offer under the same names. The two sign-in tools are each adapter's
// own, since that is where the channels differ: how a shopper proves who they are.
export const STEP_TOOLS: readonly ToolContract[] = [
  {
    name: "begin_checkout",
    title: "Begin the checkout",
    description:
      "Start or resume the checkout conversation for the shopper's bag. The first time, ask the shopper once whether they want to sign in, create an account, or continue as a guest, then pass mode. With no mode from a signed-out shopper the answer is checkout_mode_required and nothing is made. Answers checkout_id, revision, the next step and what is missing. Never guess an account from an email or a phone.",
    inputSchema: input(
      {
        mode: {
          type: "string",
          enum: [...MODES],
          description:
            "guest, or account when the shopper chose to sign in or create an account. Ask once; never infer it.",
        },
        checkout_id: {
          type: "string",
          description: "A checkout_id from an earlier answer, to resume that checkout.",
        },
      },
      [],
    ),
    readOnly: false,
  },
  {
    name: "set_checkout_contact",
    title: "Set the contact",
    description:
      "Set or correct a guest's contact: first name, last name, email and phone, exactly as the shopper gave them, in one call or several. The answer says what is still missing and shows saved values masked. A refusal names the field, never its value. Never invent a value, and never ask for a password or a code.",
    inputSchema: input(
      {
        checkout_id: CHECKOUT_ID,
        revision: REVISION,
        first_name: { type: "string", description: "The shopper's first name." },
        last_name: { type: "string", description: "The shopper's last name." },
        email: { type: "string", description: "The shopper's email, for the receipt." },
        phone: {
          type: "string",
          description: "The shopper's phone, with its country code, for the delivery.",
        },
      },
      ["checkout_id", "revision"],
    ),
    readOnly: false,
  },
  {
    name: "set_checkout_destination",
    title: "Set the delivery address",
    description:
      "Set the home delivery address the shopper gave: recipient name, street, postal code, city and a two-letter country code. Atelier Velune delivers in Europe only. A pickup point needs no address: choose one with select_delivery_option instead.",
    inputSchema: input(
      {
        checkout_id: CHECKOUT_ID,
        revision: REVISION,
        address: {
          type: "object",
          description: "The address as the shopper gave it; country is two letters, such as FR.",
          properties: {
            name: { type: "string" },
            street: { type: "string" },
            postal_code: { type: "string" },
            city: { type: "string" },
            country: { type: "string" },
          },
          required: ["name", "street", "postal_code", "city", "country"],
          additionalProperties: false,
        },
      },
      ["checkout_id", "revision", "address"],
    ),
    readOnly: false,
  },
  {
    name: "list_delivery_options",
    title: "List the delivery options",
    description:
      "The delivery options Atelier Velune offers for this checkout, computed by the store: each id, label, amount in minor units and estimate, with the currency, how long they hold and the revision to choose with. Offer these and nothing else; never promise free delivery yourself.",
    inputSchema: input({ checkout_id: CHECKOUT_ID }, ["checkout_id"]),
    readOnly: true,
  },
  {
    name: "select_delivery_option",
    title: "Choose a delivery option",
    description:
      "Choose one option from list_delivery_options by its id, with the revision you hold. The store checks it again and recomputes the total: tell the shopper the new total.",
    inputSchema: input(
      {
        checkout_id: CHECKOUT_ID,
        revision: REVISION,
        option_id: { type: "string", description: "An id from list_delivery_options." },
      },
      ["checkout_id", "revision", "option_id"],
    ),
    readOnly: false,
  },
  {
    name: "prepare_payment",
    title: "Prepare the payment page",
    description:
      "Freeze the total the shopper just confirmed and get the secure Adyen page where they pay themselves. This call charges nothing. Give the shopper next_action.url and its expiry; never type, read or pass on their bank details. It is paid only when get_checkout_status says payment_confirmed.",
    inputSchema: input(
      {
        checkout_id: CHECKOUT_ID,
        revision: REVISION,
        confirmed_total: {
          type: "integer",
          minimum: 0,
          description: "The total the shopper confirmed, in minor units, from the latest answer.",
        },
      },
      ["checkout_id", "revision", "confirmed_total"],
    ),
    readOnly: false,
  },
  {
    name: "get_checkout_status",
    title: "Read the checkout's status",
    description:
      "Where a checkout stands: its status, the next step, what is missing, the totals, and the confirmation reference once Adyen confirmed. Read-only. A page the shopper came back from proves nothing: only this status does.",
    inputSchema: input({ checkout_id: CHECKOUT_ID }, ["checkout_id"]),
    readOnly: true,
  },
];

export const STEP_NAMES: readonly string[] = STEP_TOOLS.map((t) => t.name);

// The answer's schema, in the keywords the WebMCP draft's checkers read (no enum, no null).
const STRING = { type: "string" };
const AMOUNT = { type: "integer", minimum: 0 };
const VIEW_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    checkout_id: STRING,
    revision: STRING,
    status: { type: "string", description: STATUSES.join(", ") },
    step: { type: "string", description: STEPS.join(", ") },
    mode: { type: "string", description: MODES.join(", ") },
    signed_in: { type: "boolean" },
    missing: { type: "array", items: STRING },
    contact: {
      type: "object",
      description: "Masked: enough to confirm with the shopper, never the values.",
      properties: { first_name: STRING, last_name: STRING, email: STRING, phone: STRING },
      required: [],
      additionalProperties: false,
    },
    destination: {
      type: "object",
      properties: { postal_code: STRING, city: STRING, country: STRING },
      required: ["postal_code", "city", "country"],
      additionalProperties: false,
    },
    delivery: {
      type: "object",
      properties: { option_id: STRING, label: STRING, amount: AMOUNT, estimate: STRING },
      required: ["option_id", "label", "amount", "estimate"],
      additionalProperties: false,
    },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          variant_id: STRING,
          title: STRING,
          quantity: { type: "integer", minimum: 1 },
          unit_amount: AMOUNT,
          amount: AMOUNT,
        },
        required: ["variant_id", "title", "quantity", "unit_amount", "amount"],
        additionalProperties: false,
      },
    },
    totals: {
      type: "object",
      description: "Minor units.",
      properties: {
        currency: STRING,
        subtotal: AMOUNT,
        discount: AMOUNT,
        delivery: AMOUNT,
        total: AMOUNT,
      },
      required: ["currency", "subtotal", "discount", "delivery", "total"],
      additionalProperties: false,
    },
    next_action: {
      type: "object",
      properties: { type: STRING, url: { type: "string", format: "uri" }, expires_at: STRING },
      required: ["type"],
      additionalProperties: false,
    },
    order: {
      type: "object",
      properties: { id: STRING, status: { const: "authorised" } },
      required: ["id", "status"],
      additionalProperties: false,
    },
    expires_at: STRING,
  },
  required: [
    "checkout_id",
    "revision",
    "status",
    "step",
    "mode",
    "signed_in",
    "missing",
    "contact",
    "items",
    "totals",
    "next_action",
    "expires_at",
  ],
  additionalProperties: false,
};

const OPTIONS_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    checkout_id: STRING,
    revision: STRING,
    currency: STRING,
    valid_until: STRING,
    selected: { type: "string", description: "The id of the option chosen so far, if any." },
    options: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: STRING,
          label: STRING,
          requires_address: { type: "boolean" },
          amount: AMOUNT,
          estimate: STRING,
        },
        required: ["id", "label", "requires_address", "amount", "estimate"],
        additionalProperties: false,
      },
    },
  },
  required: ["checkout_id", "revision", "currency", "valid_until", "options"],
  additionalProperties: false,
};

const ERROR_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string", description: ERROR_CODES.join(", ") },
        message: STRING,
        fields: {
          type: "array",
          items: {
            type: "object",
            properties: { field: STRING, problem: STRING },
            required: ["field", "problem"],
            additionalProperties: false,
          },
        },
        choices: { type: "array", items: STRING },
      },
      required: ["code", "message"],
      additionalProperties: false,
    },
    checkout: VIEW_SCHEMA,
  },
  required: ["error"],
  additionalProperties: false,
};

/** A step's output schema: the view (the options, for the list), or a refusal. */
export const stepOutputSchema = (name: string): JsonSchema => ({
  type: "object",
  oneOf: [
    name === "list_delivery_options"
      ? OPTIONS_SCHEMA
      : {
          type: "object",
          properties: { checkout: VIEW_SCHEMA },
          required: ["checkout"],
          additionalProperties: false,
        },
    ERROR_SCHEMA,
  ],
});
