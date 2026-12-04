// Spec: knowledge/components/conversational-checkout.md
// The page's WebMCP tools for the conversational checkout: the same steps, names and answers as
// the remote MCP's (lib/conversation.ts), run by the store for the page's own session. The page
// adds one thing: the bag is the shopper's bag here, so begin_checkout sends it and remembers
// the checkout beside it, as the cart's Checkout button does.
import { lower } from "./bagSettle";
import { STEP_TOOLS, type StepAnswer, stepOutputSchema } from "./conversation";
import type { CartLine, WebMcpTool } from "./webmcp";

export type CheckoutDeps = {
  /** One step, run by the store; an answer it could not give is a `store_unavailable` refusal. */
  step(name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<StepAnswer>;
  /** The bag's lines the catalogue still knows. */
  bag(signal?: AbortSignal): Promise<CartLine[]>;
  /**
   * The bag's own checkout, remembered beside it (lib/client.ts), and the ledger of what its
   * order may take out of the bag (lib/bagSettle.ts). `paid`: the store has an order for it.
   */
  checkout: {
    remembered(): string | undefined;
    remember(id: string | undefined): void;
    hold(id: string, units: CartLine[]): void;
    held(id: string): boolean;
    paid(id: string): void;
  };
  /**
   * The page's bag sync (lib/bagLive.ts). `meet` settles confirmed orders and answers the bag
   * question still waiting for the shopper, if any; `settle` only settles.
   */
  sync: { meet(): Promise<unknown>; settle(): Promise<void> };
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// What the store's route answered: a checkout, the list of options, or a refusal. Any other body
// (a proxy's page, an empty answer) is no answer: a refusal the agent can read, never a guess.
export function readStepAnswer(body: unknown): StepAnswer {
  if (isObject(body) && (isObject(body.checkout) || isObject(body.error)))
    return body as StepAnswer;
  if (isObject(body) && (Array.isArray(body.options) || Array.isArray(body.addresses)))
    return body as StepAnswer;
  return {
    error: {
      code: "store_unavailable",
      message:
        "The store did not answer. Nothing is known to have changed: read the status, then try again.",
    },
  };
}

const LIVE = new Set(["unpaid", "action_required", "payment_pending"]);

const viewOf = (answer: StepAnswer) =>
  "checkout" in answer && !("error" in answer) && isObject(answer.checkout)
    ? answer.checkout
    : undefined;
/** A checkout this session reaches and can still pay: the only one a start may reuse. */
const live = (answer: StepAnswer) => {
  const view = viewOf(answer);
  return view && LIVE.has(view.status) ? view : undefined;
};

// Two bags wait for the shopper's word since they signed in: no checkout is begun and no payment
// page is prepared from a bag that may still change under that answer.
const RESOLVE_FIRST: StepAnswer = {
  error: {
    code: "cart_resolution_required",
    message:
      "The shopper has two bags since they signed in. Call view_cart to read both, ask them which to keep, then resolve_cart. Nothing was begun or prepared.",
  },
};

export function checkoutTools(deps: CheckoutDeps): WebMcpTool[] {
  // The store has an order: its own lines leave the bag now, before the agent reads the cart.
  const settled = async (answer: StepAnswer) => {
    const view = "checkout" in answer && isObject(answer.checkout) ? answer.checkout : undefined;
    if (view?.status === "payment_confirmed") {
      deps.checkout.paid(view.checkout_id);
      await deps.sync.settle().catch(() => undefined);
    }
    return answer;
  };
  return STEP_TOOLS.map((contract): WebMcpTool => {
    const base = {
      name: contract.name,
      title: contract.title,
      description: contract.description,
      inputSchema: contract.inputSchema,
      outputSchema: stepOutputSchema(contract.name),
      annotations: { readOnlyHint: contract.readOnly },
    };
    if (contract.name !== "begin_checkout")
      return {
        ...base,
        async execute(input, client) {
          if (
            contract.name === "prepare_payment" &&
            (await deps.sync.meet().catch(() => undefined))
          )
            return RESOLVE_FIRST;
          return settled(await deps.step(contract.name, input, client?.signal));
        },
      };
    return {
      ...base,
      async execute(input, client) {
        if (await deps.sync.meet().catch(() => undefined)) return RESOLVE_FIRST;
        let lines = await deps.bag(client?.signal);
        const asked = typeof input.checkout_id === "string" ? input.checkout_id : undefined;
        // An empty bag resumes nothing by itself: the remembered checkout still holds the pieces
        // the shopper took out, and the store reads no lines as "keep the checkout's own".
        const remembered = asked || !lines.length ? undefined : deps.checkout.remembered();
        const begin = (id: string | undefined) =>
          deps.step(
            "begin_checkout",
            {
              ...(input.mode === undefined ? {} : { mode: input.mode }),
              ...(id ? { checkout_id: id } : {}),
              lines,
            },
            client?.signal,
          );
        let answer = await begin(asked ?? remembered);
        // A start never resumes by itself (ADR-033): the checkout the page remembered is reused
        // only when the store answers it live for this session. Anything else (paid, ended,
        // another account's, a refusal) starts again from the bag; one the agent named is
        // answered as it stands.
        if (remembered && !live(answer)) {
          // If that checkout has an order, its lines leave the bag first: the new start is made
          // from what is left, never with the paid pieces again.
          await settled(answer);
          lines = await deps.bag(client?.signal);
          answer = await begin(undefined);
        }
        const view = live(answer);
        if (view) {
          deps.checkout.remember(view.checkout_id);
          const items = view.items.map((i) => ({ variantId: i.variant_id, quantity: i.quantity }));
          // An open checkout took the bag as it is; a held one keeps the ledger it has.
          if (view.status === "unpaid" || !deps.checkout.held(view.checkout_id))
            deps.checkout.hold(
              view.checkout_id,
              view.status === "unpaid" ? items : lower(items, lines),
            );
        }
        return settled(answer);
      },
    };
  });
}
