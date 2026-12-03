// Spec: knowledge/components/adyen-agentic-commerce.md
"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ExpressPay } from "@/components/ExpressPay";
import { FreeShippingGauge } from "@/components/FreeShippingGauge";
import { type BagPrice, bagSummary } from "@/lib/bagCheckout";
import { api, openBagCheckout, useCart, useChatHold } from "@/lib/client";
import type { DeliveryMethod } from "@/lib/delivery";
import { money } from "@/lib/money";

type Info = Record<string, { title: string; price: number; available: boolean }>;

const MAX_QUANTITY = 10;
// A quantity tapped several times makes one checkout and one Adyen session, not one per tap.
const EXPRESS_SETTLE_MS = 500;
const DELIVERY_NAME: Record<DeliveryMethod, string> = {
  standard: "Standard delivery",
  express: "Express delivery",
  pickup: "Pickup point",
};

// The store's own price of the bag's checkout, or nothing when it could not be read. The route's
// answer is typed as its refusal alone, so the view's four fields are checked here.
async function priceOf(id: string): Promise<BagPrice | undefined> {
  const { data } = await api().checkouts({ id }).get();
  if (!data || typeof data !== "object") return undefined;
  const view = data as {
    delivery?: { method?: unknown };
    fulfillment?: unknown;
    discount?: unknown;
    total?: unknown;
  };
  const method = view.delivery?.method;
  if (method !== "standard" && method !== "express" && method !== "pickup") return undefined;
  const { fulfillment: fee, discount, total } = view;
  if (typeof fee !== "number" || typeof discount !== "number" || typeof total !== "number")
    return undefined;
  return { method, fee, discount, total };
}

// The bag before checkout. It asks for no email: the checkout page takes the account's when the
// shopper is signed in, and asks a guest there, next to Pay. Checkout keeps the bag: only a paid
// order empties it, so Back from the checkout shows it again (owner, 2026-12-02). The summary
// also pays at once: Apple Pay, Google Pay and PayPal on the bag's own checkout, with its
// delivery (standard unless one was chosen on its page), the contact from the wallet (owner,
// 2026-12-02).
export function CartView({ variants }: { variants: Info }) {
  const { lines, setQuantity } = useCart();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // An express payment empties the bag a moment before the order's page shows: the page says
  // so, never "Your bag is empty" (owner, 2026-12-03: an empty bag flashed after paying).
  const [paid, setPaid] = useState(false);
  const known = lines.filter((l) => variants[l.variantId]);
  const subtotal = known.reduce(
    (sum, l) => sum + (variants[l.variantId]?.price ?? 0) * l.quantity,
    0,
  );
  const pieces = known.reduce((sum, l) => sum + l.quantity, 0);

  // The express buttons need the bag's checkout, made or reused as the bag settles; they are
  // drawn again for each new bag, since an Adyen session is priced once. A reused checkout keeps
  // the delivery chosen on its page, so the summary shows the store's price of it, never a guess
  // the wallets would not charge.
  const bagKey = known.map((l) => `${l.variantId}:${l.quantity}`).join(",");
  const [express, setExpress] = useState<{ id: string; bagKey: string; priced?: BagPrice }>();
  useEffect(() => {
    if (!bagKey) return;
    let active = true;
    const timer = setTimeout(async () => {
      const id = await openBagCheckout(known);
      if (!active || !id) return;
      const priced = await priceOf(id);
      if (active) setExpress({ id, bagKey, priced });
    }, EXPRESS_SETTLE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [bagKey]);
  const ready = express?.bagKey === bagKey ? express : undefined;
  // The store refused a wallet because its price changed (the bag elsewhere, a withdrawn welcome
  // offer): the summary reads the store's price again, so it shows what the wallets now charge.
  async function reprice(id: string) {
    const priced = await priceOf(id);
    setExpress((now) => (now?.id === id ? { ...now, priced } : now));
  }
  const summary = bagSummary(subtotal, ready?.priced, express?.priced?.method);
  // One set of wallets per checkout on a page: while the chat shows its own, the bag's wait.
  const inChat = useChatHold();

  async function checkout() {
    setBusy(true);
    setError(undefined);
    const id = await openBagCheckout(known);
    // Back from the checkout shows this page again, with its bag and a button to tap.
    setBusy(false);
    if (!id) {
      setError("The checkout could not be created. Check the bag and try again.");
      return;
    }
    router.push(`/checkout/${id}`);
  }

  if (paid) {
    return (
      <div className="panel mx-auto max-w-lg space-y-4 text-center" role="status">
        <h1 className="text-3xl">Payment confirmed</h1>
        <p className="text-sm text-muted">Opening your order…</p>
      </div>
    );
  }
  if (!known.length) {
    return (
      <div className="panel mx-auto max-w-lg space-y-4 text-center">
        <h1 className="text-3xl">Your bag is empty</h1>
        <p className="text-sm text-muted">
          Browse the collection, or ask your Personal Shopper for an idea.
        </p>
        <Link href="/shop" className="btn">
          Browse the collection
        </Link>
      </div>
    );
  }
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem] lg:items-start">
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-4xl">Bag</h1>
          <p className="text-sm text-muted">
            {pieces} piece{pieces === 1 ? "" : "s"}
          </p>
        </div>
        <ul className="divide-y divide-line border-y border-line">
          {known.map((l) => {
            const v = variants[l.variantId];
            if (!v) return null;
            const [name, ...rest] = v.title.split(", ");
            return (
              <li key={l.variantId} className="flex gap-4 py-4">
                {/* eslint-disable-next-line @next/next/no-img-element -- local SVG drawings need no optimiser */}
                <img
                  src={`/api/art/${l.variantId}.svg`}
                  alt=""
                  width={96}
                  height={120}
                  className="aspect-[4/5] w-24 shrink-0 rounded-xl border border-line bg-card object-cover"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{name}</p>
                      <p className="text-sm text-muted">{rest.join(" · ")}</p>
                    </div>
                    <p className="tabular-nums">{money(v.price * l.quantity)}</p>
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-3">
                    <div className="inline-flex items-center rounded-full border border-line">
                      <button
                        type="button"
                        className="size-10 cursor-pointer rounded-full text-lg"
                        aria-label={`One fewer ${name}`}
                        onClick={() => setQuantity(l.variantId, l.quantity - 1)}
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">
                        <span className="sr-only">Quantity </span>
                        {l.quantity}
                      </span>
                      <button
                        type="button"
                        className="size-10 cursor-pointer rounded-full text-lg disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={`One more ${name}`}
                        disabled={l.quantity >= MAX_QUANTITY}
                        onClick={() => setQuantity(l.variantId, l.quantity + 1)}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      className="min-h-10 cursor-pointer text-sm text-muted underline hover:text-ink"
                      onClick={() => setQuantity(l.variantId, 0)}
                    >
                      Remove<span className="sr-only"> {name}</span>
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <Link href="/shop" className="inline-block text-sm underline">
          Continue shopping
        </Link>
      </section>
      <aside className="panel space-y-5 lg:sticky lg:top-24" aria-label="Order summary">
        <FreeShippingGauge subtotal={subtotal} />
        <dl className="space-y-1.5 border-t border-line pt-4 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd className="tabular-nums">{money(subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{DELIVERY_NAME[summary.method]}</dt>
            <dd className="tabular-nums">{summary.fee ? money(summary.fee) : "Free"}</dd>
          </div>
          {summary.discount ? (
            <div className="flex justify-between">
              <dt>Welcome offer</dt>
              <dd className="tabular-nums">−{money(summary.discount)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-line pt-2 text-base font-medium">
            <dt>{summary.estimated ? "Estimated total" : "Total"}</dt>
            <dd className="tabular-nums">{money(summary.total)}</dd>
          </div>
        </dl>
        {error ? (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        ) : null}
        <button type="button" className="btn w-full" disabled={busy} onClick={checkout}>
          {busy ? "Opening checkout…" : "Checkout"}
        </button>
        <p className="flex items-center gap-3 text-xs tracking-widest text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
          OR
        </p>
        {/* A box of its own, its title centred and its wallets a step under Checkout, with no
            note under either action (owner, 2026-12-03): the wallet's own sheet says what it
            shares and asks. */}
        <section
          aria-label="Express payment"
          className="space-y-3 rounded-2xl border border-line p-4 text-center"
        >
          <h2 className="eyebrow">Express payment</h2>
          {ready && inChat === ready.id ? (
            <p className="text-sm text-muted">Express payment is open in the chat.</p>
          ) : ready ? (
            <ExpressPay
              key={ready.bagKey}
              checkoutId={ready.id}
              page="cart"
              onRepriced={() => void reprice(ready.id)}
              onPaid={(orderId) => {
                setPaid(true);
                router.push(`/orders/${orderId}`);
              }}
            />
          ) : (
            <p className="text-sm text-muted" aria-busy="true">
              Loading express payment…
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}
