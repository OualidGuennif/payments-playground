// The Adyen double for bun test: scripted stored cards and payment answers, and a
// record of every payment request so tests can assert what would have been sent.
// Spec: knowledge/components/adyen-agentic-commerce.md
import { HttpClientException } from "@adyen/api-library";
import type {
  AgentPayment,
  PayPalOrderUpdate,
  SessionRequest,
  StoredCard,
} from "../payments/adyen";

// What Adyen holds of a session: the sum of its line items if it has any, the amount it takes, and
// the one data that pays it. An express session starts not payable, so no data pays it.
type OpenSession = { items?: number; amount: number; payableAs?: string; updated?: boolean };

/** Adyen's own refusal, as its library throws it. */
const refusal = (errorCode: string) =>
  new HttpClientException({ message: "Adyen refused the request", statusCode: 422, errorCode });

type PaymentAnswer = { resultCode: string; pspReference?: string; refusalReason?: string } | Error;

const VISA: StoredCard = {
  storedPaymentMethodId: "TEST_STORED_VISA_1111",
  brand: "visa",
  lastFour: "1111",
  expiryMonth: "03",
  expiryYear: "2030",
  models: ["CardOnFile", "UnscheduledCardOnFile"],
};

export const fake = {
  cards: [VISA] as StoredCard[],
  answers: [] as PaymentAnswer[],
  payments: [] as AgentPayment[],
  // The shopperReference of every stored-card lookup and every Drop-in session request.
  lookups: [] as string[],
  sessions: [] as SessionRequest[],
  open: new Map<string, OpenSession>(),
  // Every update asked to make an express session payable; whether Adyen refuses the next ones, and
  // whether the next one's answer is lost, before or after it took effect.
  payable: [] as { sessionId: string; amount: number }[],
  payableFails: false,
  lost: undefined as "before" | "after" | undefined,
  // Run while the next session is being made, and whether Adyen refuses to make sessions.
  onSession: undefined as (() => void) | undefined,
  sessionFails: false,
  // Every update of a PayPal order's amount and delivery methods (its payment data left out).
  paypalOrders: [] as PayPalOrderUpdate[],
  // Run while the next stored-card lookup is in flight.
  onLookup: undefined as (() => void) | undefined,
  // Run while the next payment call is in flight, before it answers; `settle` is awaited there
  // and while a session is made payable.
  during: undefined as (() => void) | undefined,
  settle: undefined as (() => Promise<unknown>) | undefined,
  reset() {
    this.cards = [VISA];
    this.answers = [];
    this.payments = [];
    this.lookups = [];
    this.sessions = [];
    this.payable = [];
    this.payableFails = false;
    this.lost = undefined;
    this.open = new Map();
    this.onSession = undefined;
    this.sessionFails = false;
    this.paypalOrders = [];
    this.onLookup = undefined;
    this.during = undefined;
    this.settle = undefined;
  },
  // An update as Adyen TEST takes it (adyen-checkout-api-notes.md): once a session, at an amount its
  // line items add up to, and only the data it returns can pay afterwards.
  update(sessionId: string, amount: number): string {
    const session = this.open.get(sessionId);
    if (this.payableFails) throw refusal("999_422_001");
    if (!session || session.updated) throw refusal("999_422_002");
    if (session.items !== undefined && session.items !== amount) throw refusal("999_422_001");
    this.open.set(sessionId, { ...session, amount, updated: true, payableAs: "fake-payable" });
    return "fake-payable";
  },
  // A PayPal order takes its session's amount plus the delivery selected, once it can be paid.
  updatePayPal(input: PayPalOrderUpdate): string {
    this.paypalOrders.push({ ...input, paymentData: "sent" });
    const session = this.open.get(input.sessionId);
    const fee = input.methods.find((m) => m.selected)?.fee ?? 0;
    if (this.payableFails || !session?.payableAs || session.amount + fee !== input.amount)
      throw refusal("999_422_001");
    return `paypal-${this.paypalOrders.length}`;
  },
  /** Whether Adyen would take a payment of this session with this data. */
  pays(sessionId: string, sessionData: string): boolean {
    return this.open.get(sessionId)?.payableAs === sessionData;
  },
  answer(input: AgentPayment) {
    this.payments.push(input);
    const during = this.during;
    this.during = undefined;
    during?.();
    const next = this.answers.shift() ?? {
      resultCode: "Authorised",
      pspReference: `PSP${this.payments.length}`,
    };
    if (next instanceof Error) throw next;
    return { refusalReasonCode: undefined, ...next };
  },
};
