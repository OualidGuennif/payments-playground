// Spec: knowledge/components/adyen-agentic-commerce.md
"use client";
import { treaty } from "@elysiajs/eden";
import { useCallback, useEffect, useState } from "react";
import type { App } from "@/server/api";
import { bagCheckout, paidBag } from "./bagCheckout";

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

// The same memory for the page's conversational checkout tools (lib/webmcp-checkout.ts): the
// checkout they begin is the bag's, so its paid order empties the bag like any other.
export const bagCheckoutMemory = { remembered: rememberedCheckout, remember: rememberCheckout };

/** The bag's checkout, made or reused; the bag itself stays until its order is paid. */
export const openBagCheckout = (lines: CartLine[], email?: string): Promise<string | undefined> =>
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

/** The store answered with an order: the bag empties if this was the bag's own checkout. */
export function bagPaid(checkoutId: string): void {
  if (!paidBag(rememberedCheckout(), checkoutId)) return;
  rememberCheckout(undefined);
  clearCart();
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

// The chat's express wallets hold their checkout while shown: that checkout's own page then waits
// to reload, since a reload under an open wallet would end its Adyen session mid-payment (owner,
// 2026-11-30). The page reads the checkout again on its next refresh, once the chat lets go.
let heldInChat: string | undefined;
const HOLD_EVENT = "velune-chat-hold";
export const chatHolds = (checkoutId: string): boolean => heldInChat === checkoutId;
export function holdInChat(checkoutId: string | undefined): void {
  heldInChat = checkoutId;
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
