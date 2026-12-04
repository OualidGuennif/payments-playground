// Spec: knowledge/components/conversational-checkout.md
// The page's side of the conversational checkout: the same steps as the remote MCP's, called by
// the page's WebMCP tools. Who calls is the store's session cookie and nothing else: a bearer
// token is never read here, and a checkout id opens an account's checkout to no one.
import { Elysia } from "elysia";
import { STEP_NAMES } from "../../lib/conversation";
import { customerOf, sessionLimit } from "../accounts/account-api";
import { config } from "../core/config";
import { isRecord, json } from "../core/util";
import { outcomeOf, runStep } from "./conversation";
import { finishHostedReturn } from "./hosted";

const CHECKOUT_ID = /^chk_[A-Za-z0-9_-]+$/;
const NO_STORE = { "cache-control": "no-store" };

// The page's bag, as the page holds it, in the words the steps read.
function fromPage(input: Record<string, unknown>): Record<string, unknown> {
  const { lines, cart_id: _cart, line_items: _items, ...rest } = input;
  if (!Array.isArray(lines)) return rest;
  return {
    ...rest,
    line_items: lines
      .filter(isRecord)
      .map((l) => ({ item: { id: l.variantId }, quantity: l.quantity })),
  };
}

export const conversationApi = new Elysia({ prefix: "/api" })
  .post("/conversation/:tool", async ({ request, params, body }) => {
    const limited = sessionLimit(request, "payment");
    if (limited) return limited;
    if (!STEP_NAMES.includes(params.tool))
      return json(404, { error: { code: "not_found", message: "Unknown step" } }, NO_STORE);
    const input = isRecord(body) ? body : {};
    const answer = await runStep(
      { via: "browser", customer: customerOf(request) },
      params.tool,
      params.tool === "begin_checkout" ? fromPage(input) : input,
    );
    return json(answer.status, answer.body, NO_STORE);
  })
  // What an order took out of the bag its checkout was made from, for the browser that holds that
  // bag: read-only, the session cookie as the only proof, like a step.
  .get("/checkouts/:id/outcome", ({ request, params }) => {
    const limited = sessionLimit(request, "outcome");
    if (limited) return limited;
    if (!CHECKOUT_ID.test(params.id)) return json(400, { error: "Invalid checkout" }, NO_STORE);
    const outcome = outcomeOf({ via: "browser", customer: customerOf(request) }, params.id);
    return json(outcome.state === "unknown" ? 401 : 200, outcome, NO_STORE);
  })
  // Where Adyen's hosted page sends the shopper back. Its two parameters are asked of Adyen and
  // dropped: the checkout page that follows shows what the store knows, never what a URL says.
  .get("/checkouts/:id/paid", async ({ request, params, query }) => {
    const limited = sessionLimit(request, "payment");
    if (limited) return limited;
    if (!CHECKOUT_ID.test(params.id)) return json(400, { error: "Invalid checkout" }, NO_STORE);
    await finishHostedReturn(params.id, query.sessionId, query.sessionResult);
    return new Response(null, {
      status: 303,
      headers: { location: `${config().publicOrigin}/checkout/${params.id}`, ...NO_STORE },
    });
  });
