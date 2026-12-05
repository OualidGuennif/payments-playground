// Spec: knowledge/components/adyen-agentic-commerce.md
"use client";
import { treaty } from "@elysia/eden";
import { useCallback, useEffect, useState } from "react";
import type { App } from "@/server/api";
import { bagCheckout } from "./bagCheckout";
import { type Held, holding, lower } from "./bagSettle";

// Typed calls from the browser to the Elysia API; only types cross this import.
export const api = () => treaty<App>(window.location.origin).api;

export type CartLine = { variantId: string; quantity: number };
const KEY = "velune-cart";
const EVENT = "velune-cart";
export const MAX_QUANTITY = 10;

// Where localStorage throws (private mode), the cart lives in this page's memory instead.
let memory: CartLine[] = [];

export function readCart(): CartLine[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((l) => typeof l?.variantId === "string") : [];
  } catch {
    return memory;
  }
}

// Every writer goes through here, so the header count and the cart page follow the page's
// WebMCP tools as they follow the buttons. A change to an account's bag is noted as unsaved here,
// not by whoever hears the event: a bag emptied before the sync listens (a checkout page that
// loads already paid) would otherwise never reach the account, whose copy would bring the paid
// pieces back. `fromAccount` is the account's own copy taking the browser's place: nothing to save.
function writeCart(next: CartLine[], fromAccount = false): CartLine[] {
  memory = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: memory holds it */
  }
  if (!fromAccount && bagNote("owner")) setBagNote("unsaved", "1");
  // Whoever wrote, each open checkout's ledger follows the bag down (lib/bagSettle.ts).
  const held = heldCheckouts();
  if (held.length) setHeldCheckouts(held.map((h) => ({ ...h, units: lower(h.units, next) })));
  window.dispatchEvent(new Event(EVENT));
  return next;
}

export function addToCart(variantId: string, quantity = 1): CartLine[] {
  const current = readCart();
  const found = current.find((l) => l.variantId === variantId);
  return writeCart(
    found
      ? current.map((l) =>
          l.variantId === variantId
            ? { ...l, quantity: Math.min(MAX_QUANTITY, l.quantity + quantity) }
            : l,
        )
      : [...current, { variantId, quantity: Math.min(MAX_QUANTITY, quantity) }],
  );
}

export function setCartQuantity(variantId: string, quantity: number): CartLine[] {
  return writeCart(
    readCart()
      .map((l) => (l.variantId === variantId ? { ...l, quantity } : l))
      .filter((l) => l.quantity > 0),
  );
}

export const clearCart = (): CartLine[] => writeCart([]);

/** The account's bag takes the browser's place (knowledge/components/account-bag.md). */
export const replaceCart = (lines: CartLine[]): CartLine[] =>
  writeCart(
    lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
    true,
  );

// What the account-bag sync remembers beside the bag: `owner`, the opaque tag of the account this
// bag belongs to (never an email or an id), and `unsaved`, set while a change has not reached it.
export type BagNote = "owner" | "unsaved";
const notes = new Map<BagNote, string>();
export function bagNote(note: BagNote): string | undefined {
  try {
    return localStorage.getItem(`velune-bag-${note}`) ?? undefined;
  } catch {
    return notes.get(note);
  }
}
export function setBagNote(note: BagNote, value: string | undefined): void {
  if (value) notes.set(note, value);
  else notes.delete(note);
  try {
    if (value) localStorage.setItem(`velune-bag-${note}`, value);
    else localStorage.removeItem(`velune-bag-${note}`);
  } catch {
    /* private mode: memory holds it */
  }
}
export const CART_EVENT = EVENT;

// The bag's open checkout, remembered beside the bag (src/lib/bagCheckout.ts).
const CHECKOUT_KEY = "velune-bag-checkout";
let memoryCheckout: string | undefined;
function rememberedCheckout(): string | undefined {
  try {
    return localStorage.getItem(CHECKOUT_KEY) ?? undefined;
  } catch {
    return memoryCheckout;
  }
}
function rememberCheckout(id: string | undefined): void {
  memoryCheckout = id;
  try {
    if (id) localStorage.setItem(CHECKOUT_KEY, id);
    else localStorage.removeItem(CHECKOUT_KEY);
  } catch {
    /* private mode: memory holds it */
  }
}

// What the bag remembers of its checkouts and of the orders it already lost pieces to: lists of
// ids and counts, kept beside the bag (ADR-033). Never a contact, an email or a customer id.
const lists = new Map<string, string>();
function readList<T>(key: string): T[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    try {
      return JSON.parse(lists.get(key) ?? "[]");
    } catch {
      return [];
    }
  }
}
function writeList(key: string, value: unknown[]): void {
  const text = JSON.stringify(value);
  lists.set(key, text);
  try {
    if (value.length) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
  } catch {
    /* private mode: memory holds it */
  }
}

const HELD_KEY = "velune-bag-held";
/** The checkouts begun from this bag whose order may still come, each with its ledger. */
export const heldCheckouts = (): Held[] =>
  readList<Held>(HELD_KEY).filter((h) => typeof h?.id === "string" && Array.isArray(h.units));
export const setHeldCheckouts = (held: Held[]): void => writeList(HELD_KEY, held);
/** That checkout took these bag lines: its order may take them out, and nothing added later. */
export const holdBag = (id: string, units: CartLine[]): void =>
  setHeldCheckouts(holding(heldCheckouts(), id, units));

const SETTLED_KEY = "velune-bag-settled";
/** The checkouts whose orders this copy of the bag already lost its pieces to. */
export const settledCheckouts = (): string[] =>
  readList<string>(SETTLED_KEY).filter((id) => typeof id === "string");
export const setSettledCheckouts = (ids: string[]): void => writeList(SETTLED_KEY, ids);

/** The browser's own change to the bag, as a button makes it: noted for the account's copy. */
export const changeCart = (lines: CartLine[]): CartLine[] =>
  writeCart(lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })));

// The same memory for the page's conversational checkout tools (lib/webmcp-checkout.ts): the
// checkout they begin is the bag's, so its confirmed order takes its lines out like any other.
export const bagCheckoutMemory = {
  remembered: rememberedCheckout,
  remember: rememberCheckout,
  hold: holdBag,
  held: (id: string): boolean => heldCheckouts().some((h) => h.id === id),
};

/** The bag's checkout, made or reused; the bag itself stays until its order is paid. */
export async function openBagCheckout(
  lines: CartLine[],
  email?: string,
): Promise<string | undefined> {
  const id = await openCheckout(lines, email);
  if (id) holdBag(id, lines);
  return id;
}

const openCheckout = (lines: CartLine[], email?: string): Promise<string | undefined> =>
  bagCheckout(
    {
      remembered: rememberedCheckout,
      remember: rememberCheckout,
      update: async (id, next) => {
        const { data, error } = await api().checkouts({ id }).lines.post({ lines: next });
        if (error || !data || "error" in data) return false;
        const view = data as { phase?: string; status?: string };
        return view.phase === "open" && view.status !== "canceled";
      },
      create: async (next, address) => {
        const { data, error } = await api().checkouts.post(
          address ? { lines: next, email: address } : { lines: next },
        );
        return !error && data && "id" in data && typeof data.id === "string" ? data.id : undefined;
      },
    },
    lines,
    email,
  );

// The store has an order to take out of the bag: whoever keeps the bag settles it (BagSync).
export const SETTLE_EVENT = "velune-bag-settle";

/**
 * The store answered with an order for this checkout. Nothing is emptied here: the bag is
 * settled against that order's own lines, on the store's word (lib/bagSync.ts `settleUp`). A
 * checkout this browser remembered before it kept ledgers is held now, for the bag as it is.
 */
export function bagPaid(checkoutId: string): void {
  if (rememberedCheckout() === checkoutId) {
    if (!bagCheckoutMemory.held(checkoutId)) holdBag(checkoutId, readCart());
    rememberCheckout(undefined);
  }
  if (bagCheckoutMemory.held(checkoutId)) window.dispatchEvent(new Event(SETTLE_EVENT));
}

// The Ask panel's bag changed: the site's bag takes its lines, and an open checkout page hears it.
export const BAG_EVENT = "velune-bag";
export type BagChange = { lines: CartLine[]; checkoutId?: string; paid: boolean };
export function followBag(change: BagChange): void {
  writeCart(
    change.paid
      ? []
      : change.lines.map((l) => ({ ...l, quantity: Math.min(MAX_QUANTITY, l.quantity) })),
  );
  window.dispatchEvent(new CustomEvent<BagChange>(BAG_EVENT, { detail: change }));
}

// The chat's express wallets and their checkout. While they are shown the bag page draws none of
// its own for it (`useChatHold`). While one of them is paying, the checkout's own page waits to
// reload, since a reload would end the wallet's Adyen session mid-payment (owner, 2026-11-30).
// Wallets that are only shown hold nothing back: since they show with every bag, a page that
// waited for them never took the delivery chosen on it (owner, 2026-12-05).
let heldInChat: string | undefined;
let payingInChat = false;
const HOLD_EVENT = "velune-chat-hold";
export const chatPays = (checkoutId: string): boolean => payingInChat && heldInChat === checkoutId;
export function holdInChat(checkoutId: string | undefined, paying = false): void {
  heldInChat = checkoutId;
  payingInChat = paying && checkoutId !== undefined;
  window.dispatchEvent(new Event(HOLD_EVENT));
}
/** The checkout the chat's express wallets hold now, followed as it changes. */
export function useChatHold(): string | undefined {
  const [held, setHeld] = useState(heldInChat);
  useEffect(() => {
    const sync = () => setHeld(heldInChat);
    sync();
    window.addEventListener(HOLD_EVENT, sync);
    return () => window.removeEventListener(HOLD_EVENT, sync);
  }, []);
  return held;
}

export function useCart() {
  const [lines, setLines] = useState<CartLine[]>([]);
  useEffect(() => {
    setLines(readCart());
    const sync = () => setLines(readCart());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const add = useCallback((variantId: string, quantity = 1) => {
    addToCart(variantId, quantity);
  }, []);
  const setQuantity = useCallback((variantId: string, quantity: number) => {
    setCartQuantity(variantId, quantity);
  }, []);
  const clear = useCallback(() => {
    clearCart();
  }, []);
  return { lines, add, setQuantity, clear, count: lines.reduce((n, l) => n + l.quantity, 0) };
}
