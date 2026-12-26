// The Adyen double for bun test: scripted stored cards and payment answers, and a
// record of every payment request so tests can assert what would have been sent.
// Spec: knowledge/components/adyen-agentic-commerce.md
import type {
  AgentPayment,
  PayPalOrderUpdate,
  SessionRequest,
  StoredCard,
} from "../payments/adyen";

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
  // Every update asked to make an express session payable, and whether the next ones fail: true
  // or "unknown" as a lost answer, "refused" as Adyen turning the update away.
  payable: [] as { sessionId: string; amount: number }[],
  payableFails: false as boolean | "unknown" | "refused",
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
    this.onSession = undefined;
    this.sessionFails = false;
    this.paypalOrders = [];
    this.onLookup = undefined;
    this.during = undefined;
    this.settle = undefined;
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
