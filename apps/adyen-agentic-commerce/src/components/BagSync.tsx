// Spec: knowledge/components/account-bag.md
"use client";
// The account's bag, on every page: a sign-in joins it to the browser's, then each change in the
// browser is saved to the account. It draws nothing until both bags hold pieces and differ; then
// it asks once, in the store's shared modal. The rules are in src/lib/bagSync.ts.
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SESSION_EVENT } from "@/components/AccountMenu";
import { ChatOverlayModal } from "@/components/ChatOverlayModal";
import { type BagLine, count, joining } from "@/lib/bagMerge";
import {
  type BagDeps,
  type BagRead,
  type BagSave,
  type Choice,
  canAsk,
  type Question,
  syncer,
} from "@/lib/bagSync";
import { bagNote, CART_EVENT, readCart, replaceCart, setBagNote, useCart } from "@/lib/client";

const BAG = "/api/account/bag";
const plain = (lines: BagLine[]) =>
  lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }));

async function readBag(): Promise<BagRead> {
  try {
    const response = await fetch(BAG, { cache: "no-store" });
    if (response.status === 401) return { status: "signed_out" };
    const body = response.ok ? await response.json() : undefined;
    if (body?.owner === null) return { status: "signed_out" };
    return Array.isArray(body?.lines) && typeof body?.owner === "string"
      ? { status: "ok", lines: body.lines, owner: body.owner }
      : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

async function saveBag(lines: BagLine[], owner: string): Promise<BagSave> {
  try {
    // keepalive: a change made just before leaving the page still reaches the account.
    const response = await fetch(BAG, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lines: plain(lines), owner }),
      keepalive: true,
    });
    if (response.ok) return "ok";
    if (response.status === 401) return "signed_out";
    return response.status === 409 ? "other_account" : "failed";
  } catch {
    return "failed";
  }
}

const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;

export function BagAsk({
  kept,
  fresh,
  busy,
  failed,
  onChoice,
  onClose,
}: {
  kept: number;
  fresh: number;
  busy: boolean;
  failed: boolean;
  onChoice: (choice: Choice) => void;
  onClose: () => void;
}) {
  return (
    <ChatOverlayModal title="You already have a bag" busy={busy} onClose={onClose}>
      <p className="text-sm text-muted">
        Your account kept {pieces(kept)} from an earlier visit, and this bag holds {pieces(fresh)}.
        Keep both to put them together, or keep only this bag and let the earlier{" "}
        {kept === 1 ? "piece" : "pieces"} go.
      </p>
      <div className="grid gap-2">
        <button
          type="button"
          className="btn w-full"
          data-autofocus
          disabled={busy}
          onClick={() => onChoice("both")}
        >
          Keep both
        </button>
        <button
          type="button"
          className="btn-ghost w-full"
          disabled={busy}
          onClick={() => onChoice("only")}
        >
          Keep only this bag
        </button>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-bad">
          That was not saved. Your bags are unchanged: try again.
        </p>
      ) : null}
    </ChatOverlayModal>
  );
}

export function BagSync() {
  const askable = canAsk(usePathname() ?? "/");
  const { lines } = useCart();
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Set while this component writes the browser's bag, so its own write is not saved back.
  const writing = useRef(false);

  const deps = useMemo<BagDeps>(
    () => ({
      read: readBag,
      save: saveBag,
      browser: () => plain(readCart()),
      replace: (next) => {
        writing.current = true;
        try {
          replaceCart(next);
        } finally {
          writing.current = false;
        }
      },
      marker: () => bagNote("owner"),
      mark: (owner) => setBagNote("owner", owner),
      unsaved: () => bagNote("unsaved") === "1",
      setUnsaved: (unsaved) => setBagNote("unsaved", unsaved ? "1" : undefined),
    }),
    [],
  );

  // One move at a time (a meeting, an answer, a save): see `syncer`.
  const sync = useMemo(() => syncer(deps), [deps]);
  const meetNow = useCallback(() => sync.meet().catch(() => undefined), [sync]);

  // On load, on a session change, and on leaving a page where the question had to wait.
  useEffect(() => {
    if (!askable) return;
    let live = true;
    const run = () =>
      void meetNow().then((asked) => {
        if (live) setQuestion(asked ?? null);
      });
    run();
    window.addEventListener(SESSION_EVENT, run);
    return () => {
      live = false;
      window.removeEventListener(SESSION_EVENT, run);
    };
  }, [askable, meetNow]);

  useEffect(() => {
    const onChange = () => {
      if (!writing.current) void sync.changed();
    };
    window.addEventListener(CART_EVENT, onChange);
    // A change made before this listened (the checkout page empties a paid bag as it mounts, and
    // no meeting runs there) is saved now.
    if (deps.unsaved()) void sync.changed();
    return () => window.removeEventListener(CART_EVENT, onChange);
  }, [sync, deps]);

  // The bag moved under an open question (emptied, made the same, or answered in another tab): it
  // may need no answer now. `lines` is only the signal that it moved; the bag is read fresh.
  useEffect(() => {
    if (!question || busy) return;
    const answered = deps.marker() === question.owner;
    if (!answered && joining(question.account, deps.browser()) === "ask") return;
    setQuestion(null);
    void meetNow().then((asked) => setQuestion(asked ?? null));
  }, [question, busy, lines, deps, meetNow]);

  const answer = useCallback(
    async (choice: Choice, closing = false) => {
      if (!question) return;
      setBusy(true);
      setFailed(false);
      const kept = await sync.choose(question, choice).catch(() => false);
      setBusy(false);
      // Closed without an answer that the store kept: both bags stay, and it is asked next time.
      if (kept || closing) setQuestion(null);
      else setFailed(true);
    },
    [sync, question],
  );

  if (!question || !askable) return null;
  return (
    <BagAsk
      kept={count(question.account)}
      fresh={count(lines)}
      busy={busy}
      failed={failed}
      onChoice={(choice) => void answer(choice)}
      onClose={() => void answer("both", true)}
    />
  );
}
