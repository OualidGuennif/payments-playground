// Spec: knowledge/components/account-bag.md
"use client";
// The page's one bag sync: the layout's component (BagSync) and the page's WebMCP tools share
// it, so a meeting, an answer, a save and a settlement run one at a time whoever asked, and an
// agent's answer to the bag question is the modal's own (lib/bagSync.ts).
import type { BagLine } from "./bagMerge";
import { type BagDeps, type BagRead, type BagSaved, type Outcome, syncer } from "./bagSync";
import {
  bagNote,
  changeCart,
  heldCheckouts,
  readCart,
  replaceCart,
  setBagNote,
  setHeldCheckouts,
  setSettledCheckouts,
  settledCheckouts,
} from "./client";

const BAG = "/api/account/bag";
const plain = (lines: BagLine[]) =>
  lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }));
const idsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];

async function readBag(): Promise<BagRead> {
  try {
    const response = await fetch(BAG, { cache: "no-store" });
    if (response.status === 401) return { status: "signed_out" };
    const body = response.ok ? await response.json() : undefined;
    if (body?.owner === null) return { status: "signed_out" };
    return Array.isArray(body?.lines) && typeof body?.owner === "string"
      ? { status: "ok", lines: body.lines, owner: body.owner, settled: idsOf(body.settled) }
      : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

async function saveBag(lines: BagLine[], owner: string, settled?: string[]): Promise<BagSaved> {
  try {
    // keepalive: a change made just before leaving the page still reaches the account.
    const response = await fetch(BAG, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lines: plain(lines), owner, ...(settled ? { settled } : {}) }),
      keepalive: true,
    });
    if (response.status === 401) return "signed_out";
    if (!response.ok) return response.status === 409 ? "other_account" : "failed";
    const body = await response.json().catch(() => undefined);
    return Array.isArray(body?.lines)
      ? { result: "ok", lines: plain(body.lines), settled: idsOf(body.settled) }
      : "ok";
  } catch {
    return "failed";
  }
}

// What the store knows of a checkout begun from this bag. No answer, or one that needs a
// sign-in, is unknown: the ledger waits, and nothing leaves the bag on a guess.
async function outcome(checkoutId: string): Promise<Outcome> {
  try {
    const response = await fetch(`/api/checkouts/${encodeURIComponent(checkoutId)}/outcome`, {
      cache: "no-store",
    });
    if (!response.ok) return { state: "unknown" };
    const body = await response.json();
    if (body?.state === "paid" && Array.isArray(body.lines))
      return { state: "paid", lines: plain(body.lines) };
    return { state: body?.state === "open" || body?.state === "gone" ? body.state : "unknown" };
  } catch {
    return { state: "unknown" };
  }
}

// Set while the sync writes the browser's bag itself, so its own write is not saved back.
let writing = false;
export const syncWrites = (): boolean => writing;

export const bagDeps: BagDeps = {
  read: readBag,
  save: saveBag,
  browser: () => plain(readCart()),
  replace: (next) => {
    writing = true;
    try {
      replaceCart(next);
    } finally {
      writing = false;
    }
  },
  write: (next) => void changeCart(next),
  held: heldCheckouts,
  setHeld: setHeldCheckouts,
  settled: settledCheckouts,
  setSettled: setSettledCheckouts,
  outcome,
  marker: () => bagNote("owner"),
  mark: (owner) => setBagNote("owner", owner),
  unsaved: () => bagNote("unsaved") === "1",
  setUnsaved: (unsaved) => setBagNote("unsaved", unsaved ? "1" : undefined),
};

/** One move at a time for the whole page (see `syncer`). */
export const bagSync = syncer(bagDeps);

// An agent answered the bag question through the page's tools: the modal has nothing left to ask.
export const BAG_ANSWERED_EVENT = "velune-bag-answered";
