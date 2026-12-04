// Spec: knowledge/components/webmcp.md
// Registers the store's WebMCP tools while a shopping page is open in a browser that has
// document.modelContext; elsewhere it does nothing. Renders nothing. It sits in the root layout,
// so every shopping page offers the tools as soon as it hydrates, with no click and no visit
// to the docs, once per document: moving between shopping pages registers nothing again.
"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { BAG_ANSWERED_EVENT, bagDeps, bagSync } from "@/lib/bagLive";
import {
  addToCart,
  bagCheckoutMemory,
  bagPaid,
  openBagCheckout,
  readCart,
  setCartQuantity,
} from "@/lib/client";
import type { StepAnswer } from "@/lib/conversation";
import {
  type CatalogProduct,
  type ModelContext,
  registerAll,
  shopTools,
  toolsAllowedOn,
} from "@/lib/webmcp";
import { readStepAnswer } from "@/lib/webmcp-checkout";

// document.modelContext is the draft's entry point; navigator.modelContext is its deprecated one,
// still on earlier Chrome builds.
function modelContext(): ModelContext | undefined {
  const found =
    (document as { modelContext?: ModelContext }).modelContext ??
    (navigator as { modelContext?: ModelContext }).modelContext;
  return typeof found?.registerTool === "function" ? found : undefined;
}

async function catalog(
  filters: { q?: string; category?: string; maxPrice?: number },
  signal?: AbortSignal,
): Promise<CatalogProduct[]> {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.category) params.set("category", filters.category);
  if (filters.maxPrice !== undefined) params.set("max_price", String(filters.maxPrice));
  const response = await fetch(`/api/catalog?${params}`, { signal });
  if (!response.ok) throw new Error(`The catalogue answered ${response.status}`);
  return ((await response.json()) as { products: CatalogProduct[] }).products;
}

// The session cookie is httpOnly: the page asks the store, and an answer it cannot read is "no".
async function signedIn(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch("/api/session", { cache: "no-store", signal });
    if (!response.ok) return false;
    return Boolean(((await response.json()) as { customer?: unknown }).customer);
  } catch {
    return false;
  }
}

// One step of the conversational checkout, run by the store for this page's session. An answer
// that did not come is a refusal the agent can read, never a guess.
async function step(
  name: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<StepAnswer> {
  try {
    const response = await fetch(`/api/conversation/${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
      signal,
    });
    return readStepAnswer(await response.json());
  } catch {
    return readStepAnswer(undefined);
  }
}

export function WebMcpTools() {
  const allowed = toolsAllowedOn(usePathname());
  const router = useRouter();
  useEffect(() => {
    const context = allowed ? modelContext() : undefined;
    if (!context) return;
    const controller = new AbortController();
    void registerAll(
      context,
      shopTools({
        catalog,
        cart: { read: readCart, add: addToCart, setQuantity: setCartQuantity },
        // No email is made up for the shopper: without one, the checkout page asks for it.
        createCheckout: (lines, email) => openBagCheckout(lines, email),
        navigate: (path) => router.push(path),
        origin: window.location.origin,
        signedIn,
        here: () => window.location.pathname,
        step,
        bagCheckout: { ...bagCheckoutMemory, paid: bagPaid },
        bagSync: {
          meet: () => bagSync.meet(),
          settle: () => bagSync.settle(),
          choose: (question, choice) => bagSync.choose(question, choice),
          owner: () => bagDeps.marker(),
          answered: () => window.dispatchEvent(new Event(BAG_ANSWERED_EVENT)),
        },
      }),
      controller,
    );
    return () => controller.abort();
  }, [allowed, router]);
  return null;
}
