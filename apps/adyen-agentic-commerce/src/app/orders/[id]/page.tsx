// Spec: knowledge/components/adyen-agentic-commerce.md
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { StatusPill } from "@/components/StatusPill";
import { arrivesBy, dayText, deliveredTo, METHODS } from "@/lib/delivery";
import { money } from "@/lib/money";
import { barcode, orderLabel } from "@/lib/orderNumber";
import { currentCustomer } from "@/lib/session";
import type { Order } from "@/server/commerce/commerce";
import { get } from "@/server/core/db";

export const metadata = { title: "Order" };
export const dynamic = "force-dynamic";

// The store is in Paris: a receipt reads the shop's clock, whatever the server's zone.
const stamp = (iso: string) =>
  new Date(iso)
    .toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Paris",
    })
    .replace(" at ", " · ")
    .toUpperCase();

function Row({
  label,
  children,
  strong,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? "text-ink" : ""}`}>
      <dt className="shrink-0 uppercase">{label}</dt>
      <dd className="min-w-0 text-right tabular-nums">{children}</dd>
    </div>
  );
}

function Barcode({ text }: { text: string }) {
  const { bars, width } = barcode(text);
  return (
    <svg
      viewBox={`0 0 ${width} 40`}
      preserveAspectRatio="none"
      className="h-14 w-full text-ink"
      aria-hidden="true"
      focusable="false"
    >
      {bars.map((b) => (
        <rect key={b.x} x={b.x} y={0} width={b.w} height={40} fill="currentColor" />
      ))}
    </svg>
  );
}

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const order = get<Order>("orders", (await params).id);
  if (!order) notFound();
  // The order's link is enough to read it, so a wallet's address shows whole to its own signed-in
  // account only; anyone else reads the postal code and the city.
  const viewer = order.shipTo ? await currentCustomer() : undefined;
  const delivery = deliveredTo(order, Boolean(viewer && viewer.id === order.customerId));
  const method = METHODS.find((m) => m.id === order.delivery?.method) ?? METHODS[0]!;
  const number = orderLabel(order);
  // Only Adyen's authorisation makes the order go: a pending one never reads as on its way.
  const confirmed = order.status === "authorised";
  const items = order.lines.reduce((n, l) => n + l.quantity, 0) + (order.welcomeOffer ? 1 : 0);

  return (
    <div className="mx-auto w-full max-w-md space-y-6 pb-8">
      <div className="receipt-feed">
        <div className="receipt-slot" aria-hidden="true" />
        <article className="receipt" aria-labelledby="receipt-title">
          <div className="receipt-paper space-y-5 px-6 pt-9 pb-10 font-mono text-[0.8125rem] text-muted sm:px-8">
            <header className="space-y-4 text-center">
              <p className="inline-block rounded-md border border-ink px-2.5 py-1 text-[0.6875rem] font-semibold tracking-[0.2em] text-ink uppercase">
                Atelier Velune
              </p>
              <h1
                id="receipt-title"
                className="font-serif text-[2.5rem] leading-[1.02] text-ink sm:text-5xl"
              >
                {confirmed ? (
                  <>
                    Your order is <em className="text-accent">on its way!</em>
                  </>
                ) : (
                  <>
                    Order received, <em className="text-accent">payment pending.</em>
                  </>
                )}
              </h1>
              <p>
                {confirmed
                  ? `${method.label} delivery · arrives by ${dayText(arrivesBy(method.id, new Date(order.createdAt)))}`
                  : "Adyen has not confirmed the payment yet. This page shows it as soon as it does."}
              </p>
            </header>

            <hr className="receipt-rule" />

            <div className="space-y-1">
              <p className="text-[0.6875rem] tracking-[0.16em] uppercase">Order no.</p>
              <p className="text-3xl font-semibold tracking-tight text-ink tabular-nums sm:text-4xl">
                {number}
              </p>
            </div>
            <dl className="space-y-1.5">
              <Row label="Date">{stamp(order.createdAt)}</Row>
              <Row label="Paid by">
                {order.paidBy === "agent" ? (order.agentName ?? "Your agent") : "You"}
              </Row>
              <Row label="Status">
                <StatusPill status={order.status} />
              </Row>
            </dl>

            <hr className="receipt-rule" />

            <section aria-label="Items" className="space-y-3">
              <p className="text-[0.6875rem] tracking-[0.16em] uppercase">
                {items} {items === 1 ? "item" : "items"}
              </p>
              <ul className="space-y-3 text-ink">
                {order.lines.map((l) => (
                  <li key={l.variantId} className="space-y-0.5">
                    <p className="font-sans text-sm font-medium">{l.title}</p>
                    <p className="flex justify-between gap-3 text-muted tabular-nums">
                      <span>
                        {l.quantity} × {money(l.unitPrice)}
                      </span>
                      <span className="text-ink">{money(l.unitPrice * l.quantity)}</span>
                    </p>
                  </li>
                ))}
                {order.welcomeOffer ? (
                  <li className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element -- local SVG drawings need no optimiser */}
                      <img
                        src={`/api/art/${order.welcomeOffer.giftVariantId}.svg`}
                        alt=""
                        width={32}
                        height={40}
                        className="aspect-[4/5] w-8 shrink-0 rounded-md border border-line object-cover"
                      />
                      <span className="font-sans text-sm font-medium">
                        {order.welcomeOffer.giftTitle}{" "}
                        <span className="font-mono text-xs text-muted">× 1</span>
                      </span>
                    </span>
                    <span className="text-ok uppercase">Free</span>
                  </li>
                ) : null}
              </ul>
            </section>

            <hr className="receipt-rule" />

            <dl className="space-y-1.5">
              <Row label="Subtotal">{money(order.subtotal)}</Row>
              {order.discount ? (
                <Row label="Welcome offer -5%">
                  <span className="text-ok">-{money(order.discount)}</span>
                </Row>
              ) : null}
              <Row label={`Shipping · ${method.label}`}>
                {order.fulfillment ? money(order.fulfillment) : "Free"}
              </Row>
            </dl>
            <dl className="receipt-total">
              <Row label="Total" strong>
                <span className="text-2xl font-semibold">{money(order.total)}</span>
              </Row>
            </dl>

            <hr className="receipt-rule" />

            <div className="space-y-1">
              <p className="text-[0.6875rem] tracking-[0.16em] uppercase">
                {delivery.label === "Pickup at" ? "Pickup at" : "Ship to"}
              </p>
              <p className="font-sans text-sm text-ink">{delivery.text}</p>
            </div>
            <dl className="space-y-1.5 text-xs">
              <Row label="Adyen ref.">
                <span className="break-all text-ink">{order.pspReference ?? "pending"}</span>
              </Row>
              <Row label="Notification">
                {order.webhook ? `${order.webhook.eventCode} received` : "waiting"}
              </Row>
            </dl>

            <hr className="receipt-rule" />

            <footer className="space-y-2 text-center">
              <Barcode text={number} />
              <p className="tracking-[0.3em] text-ink">{number}</p>
              <p className="pt-2 text-[0.6875rem] tracking-[0.2em] uppercase">
                Thank you · Merci · Adyen Sandbox
              </p>
            </footer>
          </div>
        </article>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/shop" className="btn">
          Continue shopping
        </Link>
        {viewer || order.customerId ? (
          <Link href="/account#orders" className="btn-ghost">
            Your orders
          </Link>
        ) : null}
      </div>
    </div>
  );
}
