// Spec: knowledge/components/conversational-checkout.md
// The page's WebMCP tools for the conversational checkout: the same steps, names and answers as
// the remote MCP's (lib/conversation.ts), run by the store for the page's own session. The page
// adds one thing: the bag is the shopper's bag here, so begin_checkout sends it and remembers
// the checkout beside it, as the cart's Checkout button does.
import { STEP_TOOLS, type StepAnswer, stepOutputSchema } from "./conversation";
import type { CartLine, WebMcpTool } from "./webmcp";

export type CheckoutDeps = {
  /** One step, run by the store; an answer it could not give is a `store_unavailable` refusal. */
  step(name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<StepAnswer>;
  /** The bag's lines the catalogue still knows. */
  bag(signal?: AbortSignal): Promise<CartLine[]>;
  /** The bag's own checkout, remembered beside it (lib/client.ts). */
  checkout: { remembered(): string | undefined; remember(id: string | undefined): void };
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// What the store's route answered: a checkout, the list of options, or a refusal. Any other body
// (a proxy's page, an empty answer) is no answer: a refusal the agent can read, never a guess.
export function readStepAnswer(body: unknown): StepAnswer {
  if (isObject(body) && (isObject(body.checkout) || isObject(body.error)))
    return body as StepAnswer;
  if (isObject(body) && Array.isArray(body.options)) return body as StepAnswer;
  return {
    error: {
      code: "store_unavailable",
      message:
        "The store did not answer. Nothing is known to have changed: read the status, then try again.",
    },
  };
}

const LIVE = new Set(["unpaid", "action_required", "payment_pending"]);

// The remembered checkout no longer serves this bag: paid, ended, another account's, or gone.
function spent(answer: StepAnswer, mode: unknown): boolean {
  if ("checkout" in answer && !("error" in answer)) return !LIVE.has(answer.checkout.status);
  if (!("error" in answer)) return false;
  const { code } = answer.error;
  return (
    code === "not_found" ||
    code === "checkout_expired" ||
    code === "checkout_not_editable" ||
    (code === "sign_in_required" && mode === "guest")
  );
}

export function checkoutTools(deps: CheckoutDeps): WebMcpTool[] {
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
        execute: (input, client) => deps.step(contract.name, input, client?.signal),
      };
    return {
      ...base,
      async execute(input, client) {
        const lines = await deps.bag(client?.signal);
        const asked = typeof input.checkout_id === "string" ? input.checkout_id : undefined;
        const known = asked ?? deps.checkout.remembered();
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
        let answer = await begin(known);
        // Only the checkout the page remembered by itself is replaced; one the agent named is
        // answered as it stands.
        if (known && !asked && spent(answer, input.mode)) answer = await begin(undefined);
        if ("checkout" in answer && !("error" in answer) && LIVE.has(answer.checkout.status))
          deps.checkout.remember(answer.checkout.checkout_id);
        return answer;
      },
    };
  });
}
