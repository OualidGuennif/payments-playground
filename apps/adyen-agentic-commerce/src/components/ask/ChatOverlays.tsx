"use client";
// Spec: knowledge/components/ask-agent.md
// The checkout card's overlays above the Personal Shopper (ADR-021): the checkout's contact,
// delivery, payment in Drop-in and confirmation in one sheet, a card save in Drop-in, a budget to allow or to raise, and the chat-pay confirmation.
// Each uses the store's own routes and step-up; the panel reads the session and the checkout again
// once one is done.
import { useCallback, useEffect, useRef, useState } from "react";
import type { accountView, checkoutView } from "@/server/api";
import { AgentLimit } from "@/components/AgentLimit";
import { ChatOverlayModal } from "@/components/ChatOverlayModal";
import { DeliveryPicker } from "@/components/DeliveryPicker";
import { DropinPanel, type SessionInfo } from "@/components/DropinPanel";
import { type PayResolved, PayIdentityStep } from "@/components/PayIdentityModal";
import { type Confirm, StepUp } from "@/components/StepUp";
import { TestCardList } from "@/components/TestCardList";
import { api, holdInChat } from "@/lib/client";
import { arrivesBy, dayText, type Delivery, METHODS, placesFor, placeText } from "@/lib/delivery";
import { money } from "@/lib/money";
import { shopperWords } from "@/lib/shopper-words";
import { askCall } from "./askClient";
import { AskConnect } from "./AskConnect";

type AccountView = Awaited<ReturnType<typeof accountView>>;
type Agent = AccountView["agents"][number];

// The checkout's own payment as one sheet above the chat, in steps that never close in between
// (owner, 2026-11-30): a guest's contact (the email, then sign in, a new account or a guest), the
// delivery (method and place from the store's lists, the total with its fee), then Drop-in with
// the TEST cards above it, then a confirmation that says plainly the order is paid and when it
// arrives. The session is priced on the server after the delivery is saved, the checkout is held
// for the form before Adyen is called, and the order comes only from Adyen's answer read on the
// server.
type CheckoutShown = ReturnType<typeof checkoutView>;
export type SheetStep = "contact" | "delivery" | "pay" | "done";
const STEPS: { id: SheetStep; label: string }[] = [
  { id: "contact", label: "Contact" },
  { id: "delivery", label: "Delivery" },
  { id: "pay", label: "Payment" },
  { id: "done", label: "Confirmed" },
];

// Eden narrows these routes' answers to never once the error branch is ruled out; they return
// checkoutView's shape.
const shownOf = (data: unknown): CheckoutShown | undefined =>
  typeof data === "object" && data !== null && !("error" in data)
    ? (data as CheckoutShown)
    : undefined;

const pieces = (view: CheckoutShown) => view.lines.reduce((n, l) => n + l.quantity, 0);

// The step bar wears the store's one action colour, its ink (owner, 2026-11-30: "go en noir").
function StepLine({ step, contact }: { step: SheetStep; contact: boolean }) {
  const steps = contact ? STEPS : STEPS.slice(1);
  const at = steps.findIndex((s) => s.id === step);
  return (
    <ol className="flex items-center gap-2 text-xs" aria-label="Checkout steps">
      {steps.map((s, i) => (
        <li
          key={s.id}
          aria-current={i === at ? "step" : undefined}
          className={`flex flex-1 flex-col gap-1.5 ${i <= at ? "text-ink" : "text-muted"}`}
        >
          <span
            aria-hidden="true"
            className={`h-1 rounded-full ${i <= at ? "bg-ink" : "bg-line"}`}
          />
          <span className={i === at ? "font-semibold" : undefined}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function Thumb({ src, small = false }: { src: string; small?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- local SVG drawings need no optimiser
    <img
      src={src}
      alt=""
      width={small ? 32 : 40}
      height={small ? 40 : 50}
      className={`aspect-[4/5] shrink-0 rounded-md border border-line bg-card object-cover ${small ? "w-8" : "w-10"}`}
    />
  );
}

// Each line with its drawing, its amount at the right and, past one piece, the unit price under
// its name (the same reading as the chat's bag card).
function Lines({ view }: { view: CheckoutShown }) {
  return (
    <ul className="divide-y divide-line text-sm">
      {view.lines.map((l) => (
        <li key={l.id} className="flex items-center gap-3 py-2">
          <Thumb src={`/api/art/${l.variantId}.svg`} />
          <span className="min-w-0 flex-1">
            <span className="block">{l.title}</span>
            {l.quantity > 1 ? (
              <span className="block text-muted text-xs tabular-nums">
                {l.quantity} × {money(l.unitPrice)}
              </span>
            ) : null}
          </span>
          <span className="shrink-0 text-right tabular-nums">{money(l.amount)}</span>
        </li>
      ))}
      {view.gift ? (
        <li className="flex items-center gap-3 py-2">
          <Thumb src={view.gift.image} />
          <span className="min-w-0 flex-1">
            <span className="block">{view.gift.title}</span>
            <span className="block text-muted text-xs">With your welcome offer</span>
          </span>
          <span className="shrink-0 text-right text-ok">Free</span>
        </li>
      ) : null}
    </ul>
  );
}

function Totals({ view }: { view: CheckoutShown }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted">Subtotal</dt>
      <dd className="text-right tabular-nums">{money(view.subtotal)}</dd>
      {view.discount ? (
        <>
          <dt className="text-muted">Welcome offer</dt>
          <dd className="text-right text-ok tabular-nums">−{money(view.discount)}</dd>
        </>
      ) : null}
      <dt className="text-muted">Delivery</dt>
      <dd className="text-right tabular-nums">
        {view.fulfillment ? money(view.fulfillment) : "Free"}
      </dd>
      <dt className="font-semibold">Total</dt>
      <dd className="text-right font-semibold tabular-nums">{money(view.total)}</dd>
    </dl>
  );
}

// The bag, folded, at the top of Delivery and Payment: its pictures, how many pieces and the total
// in one row, the lines (and on Payment the totals) one tap away.
function BagSummary({ view, breakdown = false }: { view: CheckoutShown; breakdown?: boolean }) {
  const count = pieces(view);
  const pictures = [
    ...view.lines.map((l) => ({ id: l.id, src: `/api/art/${l.variantId}.svg` })),
    ...(view.gift ? [{ id: view.gift.id, src: view.gift.image }] : []),
  ];
  return (
    <details className="group rounded-2xl border border-line bg-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
        <span className="flex shrink-0 -space-x-3">
          {pictures.slice(0, 3).map((p) => (
            <Thumb key={p.id} src={p.src} small />
          ))}
        </span>
        <span className="min-w-0 flex-1">
          {count} {count === 1 ? "piece" : "pieces"}
          {view.gift ? <span className="text-muted"> + gift</span> : null}
        </span>
        <span className="shrink-0 text-right font-medium tabular-nums">{money(view.total)}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="space-y-3 border-line border-t px-3 pt-1 pb-3">
        <Lines view={view} />
        {breakdown ? <Totals view={view} /> : null}
      </div>
    </details>
  );
}

export function ChatCheckoutSheet({
  checkoutId,
  startAt,
  askedAt,
  refresh = 0,
  contact = false,
  onContact,
  onClose,
  onPaid,
  onViewOrder,
}: {
  checkoutId: string;
  // The agent's open_checkout may open it at payment (spec invariant 23); a tap opens Delivery.
  startAt?: "delivery" | "payment";
  // When the agent last asked for this sheet: it stays mounted, and only moves on to Payment.
  askedAt?: number;
  // Bumped by the panel when an answer shows this bag again: the sheet reads its checkout anew.
  refresh?: number;
  // A guest's checkout with no email opens on Contact, the Pay email steps, instead of a modal of
  // their own (owner, 2026-11-30): one sheet from the bag's Checkout to the confirmation.
  contact?: boolean;
  // The checkout has its email (a guest's, or an account's after a sign-in or a new account).
  onContact?: (resolved: PayResolved) => void;
  onClose: () => void;
  // The order exists: the chat's bag is read again at once, while the sheet shows the confirmation.
  onPaid: () => void;
  onViewOrder: (orderId: string) => void;
}) {
  const [view, setView] = useState<CheckoutShown>();
  // Contact stays in the step bar once passed: the shopper sees where they came from.
  const [withContact] = useState(contact);
  const [step, setStep] = useState<SheetStep>(
    contact ? "contact" : startAt === "payment" ? "pay" : "delivery",
  );
  // Contact's own screens (email, sign in, new account): each starts focus again on its field.
  const [contactAt, setContactAt] = useState("email");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  // Bumped to read the checkout again: back on Delivery after Change, or after the store refused a
  // payment because the bag changed, the totals shown must be the checkout's own, not those read
  // at open. `reads` lets only the latest read land, so an older answer never undoes a newer one.
  const [readKey, setReadKey] = useState(0);
  const reads = useRef(0);
  // Read through a ref: the panel passes a new function on each render, and a new `onFinished`
  // would remount Drop-in mid-payment and clear the card fields typed so far.
  const paid = useRef(onPaid);
  paid.current = onPaid;

  // Asked again while open: on from Delivery to Payment, never back from a payment being typed,
  // and never past Contact before the checkout has its email.
  useEffect(() => {
    if (askedAt && startAt === "payment") setStep((at) => (at === "delivery" ? "pay" : at));
  }, [askedAt, startAt]);

  useEffect(() => {
    holdInChat(checkoutId);
    return () => holdInChat(undefined);
  }, [checkoutId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: readKey asks for a new read
  useEffect(() => {
    let live = true;
    const mine = ++reads.current;
    void api()
      .checkouts({ id: checkoutId })
      .get()
      .then(({ data }) => {
        const read = shownOf(data);
        if (!live || mine !== reads.current) return;
        if (!read) return setNote("This checkout could not be read. Close this and try again.");
        setView(read);
        if (read.order) setStep("done");
        // An email given meanwhile (another tab, the agent's form) leaves nothing to ask.
        else if (read.buyer?.email) setStep((at) => (at === "contact" ? "delivery" : at));
      });
    return () => {
      live = false;
    };
  }, [checkoutId, readKey, refresh]);

  const contacted = (resolved: PayResolved) => {
    setNote(undefined);
    setReadKey((n) => n + 1);
    setStep("delivery");
    onContact?.(resolved);
  };

  const choose = async (next: Delivery) => {
    if (!view) return;
    reads.current++;
    const before = view;
    setView({ ...view, delivery: next });
    setBusy(true);
    setNote(undefined);
    const { data, error } = await api().checkouts({ id: checkoutId }).delivery.post(next);
    setBusy(false);
    const saved = error ? undefined : shownOf(data);
    if (saved) return setView(saved);
    setView(before);
    const value = error?.value as { error?: unknown } | undefined;
    setNote(typeof value?.error === "string" ? value.error : shopperWords("invalid_delivery"));
  };

  const createSession = useCallback(async (): Promise<SessionInfo> => {
    const { data, error } = await api().checkouts({ id: checkoutId }).session.post();
    if (error || !data || "error" in data) throw new Error("The payment form could not be loaded.");
    return data as SessionInfo;
  }, [checkoutId]);
  const beforePay = useCallback(
    async (sessionId: string) => {
      const { data, error } = await api()
        .checkouts({ id: checkoutId })
        ["pay-intent"].post({ sessionId });
      if (!error && data && !("error" in data)) return undefined;
      const code = (error?.value as { code?: unknown } | undefined)?.code;
      if (code === "checkout_changed" || code === "welcome_offer_ineligible") {
        setReadKey((n) => n + 1);
        return "This bag changed since the form opened. Go back to Delivery, check the total, then pay.";
      }
      return shopperWords(code === "payment_in_progress" ? code : "payment_unavailable");
    },
    [checkoutId],
  );
  const onFinished = useCallback(
    async (sessionId: string, sessionResult: string) => {
      const { data, error } = await api()
        .checkouts({ id: checkoutId })
        ["session-result"].post({ sessionId, sessionResult });
      const read = error ? undefined : shownOf(data);
      if (!read) {
        setNote("Adyen has not confirmed the payment yet. Try again in a moment.");
        return;
      }
      if (!read.order) {
        setNote("The payment did not go through. Try another card or method.");
        return;
      }
      reads.current++;
      setView(read);
      setNote(undefined);
      setStep("done");
      paid.current();
    },
    [checkoutId],
  );

  const method = view ? METHODS.find((m) => m.id === view.delivery.method) : undefined;
  const place = view
    ? placesFor(view.delivery.method).find((p) => p.id === view.delivery.placeId)
    : undefined;
  const where =
    view?.delivery.method === "pickup"
      ? "Collect at "
      : `${method?.label ?? "Standard"} delivery to `;
  // One title for every step, with what the bag costs until it is paid (owner, 2026-11-30).
  const title = (
    <>
      Checkout
      {view && step !== "done" ? (
        <span className="text-muted tabular-nums"> · {money(view.total)}</span>
      ) : null}
    </>
  );

  return (
    <ChatOverlayModal
      title={title}
      header={<StepLine step={step} contact={withContact} />}
      onClose={onClose}
      busy={busy}
      focusKey={step === "contact" ? `contact-${contactAt}` : step}
    >
      {!view ? (
        note ? null : (
          <p role="status" className="text-sm text-muted">
            Loading your bag…
          </p>
        )
      ) : step === "contact" ? (
        <PayIdentityStep
          checkoutId={checkoutId}
          source="ask"
          subtotal={view.subtotal}
          total={view.total}
          onBusy={setBusy}
          onStep={setContactAt}
          onResolved={contacted}
        />
      ) : step === "delivery" ? (
        <div className="space-y-4">
          <BagSummary view={view} />
          <DeliveryPicker
            value={view.delivery}
            subtotal={view.subtotal}
            disabled={busy}
            onChange={(next) => void choose(next)}
            quietLegend
          />
          <Totals view={view} />
          <button
            type="button"
            className="btn w-full"
            disabled={busy}
            data-autofocus
            onClick={() => {
              setNote(undefined);
              setStep("pay");
            }}
          >
            Continue to payment · {money(view.total)}
          </button>
        </div>
      ) : step === "pay" ? (
        <div className="space-y-4">
          <BagSummary view={view} breakdown />
          <div className="flex items-center justify-between gap-3 text-sm">
            <p className="min-w-0 truncate">
              <span className="text-muted">{method?.label ?? "Standard"} · </span>
              {place ? placeText(place) : null}
            </p>
            <button
              type="button"
              className="min-h-9 shrink-0 cursor-pointer rounded-full px-3 font-medium underline"
              onClick={() => {
                setNote(undefined);
                setReadKey((n) => n + 1);
                setStep("delivery");
              }}
            >
              Change
            </button>
          </div>
          <TestCardList />
          <DropinPanel
            createSession={createSession}
            beforePay={beforePay}
            onFinished={onFinished}
            flat
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-4 rounded-2xl bg-ok/10 p-4">
            <span
              aria-hidden="true"
              className="grid size-12 shrink-0 place-items-center rounded-full bg-ok text-2xl text-paper"
            >
              ✓
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-lg">Payment confirmed</p>
              <p className="text-muted text-sm">
                {/* The same short reference as the order page and the chat's bag card. */}
                {money(view.total)} paid
                {view.order ? ` · Order ${view.order.id.slice(4, 12)}` : ""}
              </p>
            </div>
          </div>
          <div className="space-y-1 text-sm">
            <p className="font-medium">
              Arrives by{" "}
              {dayText(
                arrivesBy(
                  view.delivery.method,
                  view.order?.createdAt ? new Date(view.order.createdAt) : new Date(),
                ),
              )}
            </p>
            <p>
              <span className="text-muted">{where}</span>
              {place ? placeText(place) : "your address"}
            </p>
            {view.buyer?.email ? (
              <p className="min-w-0 break-all">
                <span className="text-muted">Receipt sent to </span>
                {view.buyer.email}
              </p>
            ) : null}
          </div>
          <Lines view={view} />
          <Totals view={view} />
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" className="btn w-full" data-autofocus onClick={onClose}>
              Continue shopping
            </button>
            {view.order ? (
              <button
                type="button"
                className="btn-ghost w-full"
                onClick={() => view.order && onViewOrder(view.order.id)}
              >
                View the order
              </button>
            ) : null}
          </div>
        </div>
      )}
      {note ? (
        <p role="status" className="text-sm text-bad">
          {note}
        </p>
      ) : null}
    </ChatOverlayModal>
  );
}

export function ChatCardSaveModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState<string>();
  const createSession = useCallback(async (): Promise<SessionInfo> => {
    const { data, error } = await api().account["card-session"].post();
    if (error || !data || !("sessionData" in data))
      throw new Error("The card form could not be loaded.");
    return data as SessionInfo;
  }, []);
  const onFinished = useCallback(
    async (sessionId: string, sessionResult: string) => {
      const { data, error } = await api().account["card-result"].post({
        sessionId,
        sessionResult,
      });
      if (error || !data || !("account" in data)) {
        setNote("Adyen did not confirm the card yet. Try again in a moment.");
        return;
      }
      if (data.result === "completed") onSaved();
      else setNote(`Adyen answered: ${data.result}.`);
    },
    [onSaved],
  );
  return (
    <ChatOverlayModal title="Save a card" onClose={onClose}>
      <p className="text-sm text-muted">
        It is kept in your account on Adyen. Your Personal Shopper pays with it only within its
        budget, after you confirm the total.
      </p>
      <DropinPanel label="Save a card" createSession={createSession} onFinished={onFinished} />
      {note ? (
        <p role="status" className="text-sm">
          {note}
        </p>
      ) : null}
    </ChatOverlayModal>
  );
}

// Allow: the one-click connect with a budget. Raise: the account's own limit form and step-up, for
// the grant the conversation holds.
export function ChatBudgetModal({
  mode,
  grantId,
  onClose,
  onDone,
}: {
  mode: "connect" | "raise";
  grantId?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [agent, setAgent] = useState<Agent>();
  const [webauthn, setWebauthn] = useState(false);
  const [problem, setProblem] = useState<string>();
  const raising = mode === "raise" && grantId !== undefined;

  useEffect(() => {
    if (!raising) return;
    let live = true;
    void api()
      .account.get()
      .then(({ data }) => {
        if (!live) return;
        const view = data as AccountView | null;
        const found = view?.agents?.find((a) => a.id === grantId && !a.revoked);
        if (!view || !found) {
          setProblem("This budget could not be read. Open your account to change it.");
          return;
        }
        setAgent(found);
        setWebauthn(view.passkeys.length > 0);
      });
    return () => {
      live = false;
    };
  }, [raising, grantId]);

  const changed = (view: AccountView) => {
    const after = view.agents.find((a) => a.id === grantId);
    if (!after || after.revoked || (agent && after.spendLimit > agent.spendLimit)) onDone();
    else setAgent(after);
  };

  return (
    <ChatOverlayModal
      title={raising ? "Raise the budget" : "Let your Personal Shopper pay"}
      onClose={onClose}
    >
      {raising ? (
        agent ? (
          <AgentLimit agent={agent} hasPasskey={webauthn} onChange={changed} />
        ) : (
          <p className="text-sm text-muted" role="status">
            {problem ?? "Reading your budget…"}
          </p>
        )
      ) : (
        <AskConnect onConnected={onDone} onCancel={onClose} />
      )}
    </ChatOverlayModal>
  );
}

// A chat payment with a saved card asks for the password or a passkey once an hour.
export function ChatStepUpModal({
  webauthn,
  onDone,
}: {
  webauthn: boolean;
  onDone: (confirmed: boolean) => void;
}) {
  const confirm = async (proof: Confirm): Promise<string | undefined> => {
    const answer = await askCall<{ confirmed: boolean }>("/confirm-pay", { confirm: proof });
    if (answer.data?.confirmed) {
      onDone(true);
      return undefined;
    }
    return answer.message ?? "That did not work. Try again.";
  };
  return (
    <ChatOverlayModal title="One check before paying" onClose={() => onDone(false)}>
      <StepUp
        bare
        prompt="To pay here with your saved card, the store asks for your password or a passkey once an hour."
        hasPasskey={webauthn}
        onConfirm={confirm}
        onCancel={() => onDone(false)}
      />
    </ChatOverlayModal>
  );
}
