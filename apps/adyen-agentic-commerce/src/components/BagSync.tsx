// Spec: knowledge/components/account-bag.md
"use client";
// The account's bag, on every page: a sign-in joins it to the browser's, then each change in the
// browser is saved to the account. It draws nothing until both bags hold pieces and differ; then
// it asks once, in the store's shared modal. The rules are in src/lib/bagSync.ts.
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { SESSION_EVENT } from "@/components/AccountMenu";
import { ChatOverlayModal } from "@/components/ChatOverlayModal";
import { BAG_ANSWERED_EVENT, bagDeps as deps, bagSync as sync, syncWrites } from "@/lib/bagLive";
import { count, joining } from "@/lib/bagMerge";
import { type Choice, canAsk, type Question } from "@/lib/bagSync";
import { CART_EVENT, SETTLE_EVENT, useCart } from "@/lib/client";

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
  const meetNow = useCallback(() => sync.meet().catch(() => undefined), []);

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
    window.addEventListener(BAG_ANSWERED_EVENT, run);
    return () => {
      live = false;
      window.removeEventListener(SESSION_EVENT, run);
      window.removeEventListener(BAG_ANSWERED_EVENT, run);
    };
  }, [askable, meetNow]);

  // A confirmed order's pieces leave the bag on every page, a payment's own included: on load,
  // and when a page learns of an order (SETTLE_EVENT). No question is put from here.
  useEffect(() => {
    const settle = () => void sync.settle().catch(() => undefined);
    settle();
    window.addEventListener(SETTLE_EVENT, settle);
    return () => window.removeEventListener(SETTLE_EVENT, settle);
  }, []);

  useEffect(() => {
    const onChange = () => {
      if (!syncWrites()) void sync.changed();
    };
    window.addEventListener(CART_EVENT, onChange);
    // A change made before this listened (the checkout page empties a paid bag as it mounts, and
    // no meeting runs there) is saved now.
    if (deps.unsaved()) void sync.changed();
    return () => window.removeEventListener(CART_EVENT, onChange);
  }, []);

  // The bag moved under an open question (emptied, made the same, or answered in another tab): it
  // may need no answer now. `lines` is only the signal that it moved; the bag is read fresh.
  useEffect(() => {
    if (!question || busy) return;
    const answered = deps.marker() === question.owner;
    if (!answered && joining(question.account, deps.browser()) === "ask") return;
    setQuestion(null);
    void meetNow().then((asked) => setQuestion(asked ?? null));
  }, [question, busy, lines, meetNow]);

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
    [question],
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
