// Spec: knowledge/components/account-bag.md
// What the page does with the account's bag: join it to the browser's when a shopper signs in,
// then keep the account's copy on every change. Everything it touches comes in as `deps`, so the
// rules run in tests without a browser or a server.
import { type BagLine, joining, mergeBags, sameBag } from "./bagMerge";
import { type Held, lower, settle, settledWith } from "./bagSettle";

// `settled`: the checkouts whose orders the account's copy already lost its pieces to (ADR-033).
export type BagRead =
  | { status: "ok"; lines: BagLine[]; owner: string; settled?: string[] }
  | { status: "signed_out" }
  | { status: "failed" };

// other_account: the session is no longer the account this browser's bag is marked for.
export type BagSave = "ok" | "signed_out" | "other_account" | "failed";
// What the store kept, when it says: other lines than the ones sent mean it took out an order's
// pieces this browser's copy still held.
export type BagSaved = BagSave | { result: "ok"; lines: BagLine[]; settled: string[] };

// What the store knows of a checkout begun from this bag: an order (and its lines), still open,
// gone (canceled, expired, not this caller's), or unknown (no answer, or one that needs a sign-in).
export type Outcome = { state: "paid"; lines: BagLine[] } | { state: "open" | "gone" | "unknown" };

export type BagDeps = {
  read(): Promise<BagRead>;
  /**
   * `owner`: the account the browser believes it saves for; the store refuses another's.
   * `settled`: the orders this copy already lost its pieces to, when it is a copy of that
   * account's bag; left out when another bag joins the account's, which loses nothing.
   */
  save(lines: BagLine[], owner: string, settled?: string[]): Promise<BagSaved>;
  browser(): BagLine[];
  replace(lines: BagLine[]): void;
  /** The browser's own change, noted as unsaved like any button's. */
  write(lines: BagLine[]): void;
  held(): Held[];
  setHeld(held: Held[]): void;
  settled(): string[];
  setSettled(ids: string[]): void;
  outcome(checkoutId: string): Promise<Outcome>;
  /** The tag of the account this browser's bag belongs to, if any. */
  marker(): string | undefined;
  mark(owner: string | undefined): void;
  /** A change made here that the account has not confirmed yet. */
  unsaved(): boolean;
  setUnsaved(unsaved: boolean): void;
};

export type Question = { account: BagLine[]; owner: string; settled?: string[] };

function forget(deps: BagDeps): void {
  deps.mark(undefined);
  deps.setUnsaved(false);
}

// The browser's bag goes to the account; the mark and the flag follow the store's answer. A
// change made while the save was in flight (before the bag was marked, nothing else follows it)
// is saved in its turn, so the account never ends on an older bag than the browser's.
// `joins`: a bag that was not this account's becomes it. It lost nothing to the account's orders,
// so it names no settlement and the store takes it whole.
async function push(
  deps: BagDeps,
  lines: BagLine[],
  owner: string,
  joins = false,
  again = 2,
): Promise<BagSave> {
  const saved = await deps.save(lines, owner, joins ? undefined : deps.settled());
  const result = typeof saved === "string" ? saved : saved.result;
  if (result === "ok") {
    deps.mark(owner);
    // A bag that joined was taken whole: it holds every settlement the store names, also for the
    // save that follows a change made meanwhile, which must lose nothing to those orders either.
    if (joins && typeof saved !== "string") deps.setSettled(saved.settled);
    const current = deps.browser();
    const moved = !sameBag(lines, current);
    deps.setUnsaved(moved);
    if (moved && again > 0) return push(deps, current, owner, false, again - 1);
    // The store's copy is this bag from now on: it holds every settlement the store names, and
    // the pieces an order took while this browser was away leave here too.
    if (!moved && typeof saved !== "string") {
      if (!sameBag(saved.lines, lines)) deps.replace(saved.lines);
      deps.setSettled(saved.settled);
    }
  } else if (result !== "failed") forget(deps);
  return result;
}

/**
 * Each checkout begun from this bag is asked of the store, and a confirmed order's own units
 * leave the bag once (lib/bagSettle.ts). When the account's copy already lost them and this
 * browser holds no change of its own, nothing is taken here: the account's copy takes this one's
 * place right after, and taking them twice would cost a piece another browser added.
 */
export async function settleUp(deps: BagDeps, answer: BagRead): Promise<void> {
  const done = new Set<string>();
  for (const { id } of deps.held()) {
    const outcome = await deps.outcome(id);
    if (outcome.state === "open" || outcome.state === "unknown") continue;
    done.add(id);
    if (outcome.state !== "paid" || deps.settled().includes(id)) continue;
    if (
      answer.status === "ok" &&
      deps.marker() === answer.owner &&
      !deps.unsaved() &&
      (answer.settled ?? []).includes(id)
    ) {
      // The account's copy, already without them, is this bag: it takes its place now, on a
      // page where no meeting runs too, so the paid pieces do not wait for the next page.
      if (!sameBag(answer.lines, deps.browser())) deps.replace(answer.lines);
      deps.setSettled(answer.settled ?? []);
      continue;
    }
    const bag = deps.browser();
    // Read again: an earlier settlement in this loop lowered this ledger with the bag.
    const units = deps.held().find((h) => h.id === id)?.units ?? [];
    const next = settle(bag, lower(units, bag), outcome.lines);
    if (!sameBag(bag, next)) deps.write(next);
    deps.setSettled(settledWith(deps.settled(), id));
  }
  if (done.size) deps.setHeld(deps.held().filter((h) => !done.has(h.id)));
}

/**
 * A page load or a session change: the two bags meet. Answers the question to put to the shopper
 * when both hold pieces and differ; everything else is settled here without a word.
 */
export async function meet(deps: BagDeps): Promise<Question | undefined> {
  const answer = await deps.read();
  // Paid pieces leave first, so no bag joins or replaces another with them still in it.
  await settleUp(deps, answer);
  if (answer.status === "signed_out") return void forget(deps);
  if (answer.status !== "ok") return undefined;
  const { lines: account, owner } = answer;
  const settled = answer.settled ?? [];
  const browser = deps.browser();
  if (deps.marker() === owner) {
    // Already this account's bag. A change made here and not saved yet wins; otherwise the
    // account's copy does, since another browser may have moved it.
    if (sameBag(account, browser)) deps.setUnsaved(false);
    else if (deps.unsaved()) await push(deps, browser, owner);
    else {
      deps.replace(account);
      deps.setSettled(settled);
    }
    return undefined;
  }
  const how = joining(account, browser);
  if (how === "ask") return { account, owner, settled };
  if (how === "save") await push(deps, browser, owner, true);
  else {
    if (how === "take") deps.replace(account);
    deps.mark(owner);
    deps.setUnsaved(false);
    deps.setSettled(settled);
  }
  return undefined;
}

/** A page where no bag question is put still takes a confirmed order's pieces out. */
export async function settleOnly(deps: BagDeps): Promise<void> {
  if (!deps.held().length) return;
  const answer = await deps.read();
  await settleUp(deps, answer);
  // The change reaches the account now, as any other change of an account's bag does.
  const owner = deps.marker();
  if (owner && deps.unsaved() && answer.status === "ok" && answer.owner === owner)
    await push(deps, deps.browser(), owner);
}

export type Choice = "both" | "only";

/** The shopper's answer. False when the store did not keep it: nothing changed, ask again. */
export async function choose(deps: BagDeps, question: Question, choice: Choice): Promise<boolean> {
  // Another tab already answered: the bags are joined, and joining them again would add the
  // account's pieces a second time.
  if (deps.marker() === question.owner) return true;
  const browser = deps.browser();
  const lines = choice === "both" ? mergeBags(browser, question.account) : browser;
  // The account takes the bag before the browser does: a refused save leaves both as they were.
  // Joined bags name no settlement: the account's part already lost its paid pieces, and the
  // browser's part was settled when the two met.
  const saved = await deps.save(lines, question.owner);
  if ((typeof saved === "string" ? saved : saved.result) !== "ok") return false;
  deps.setSettled(typeof saved === "string" ? (question.settled ?? []) : saved.settled);
  // The bag may have moved while the answer was saved (another tab, a page tool): that change
  // is kept, joined the same way, and saved in its turn.
  const current = deps.browser();
  const moved = !sameBag(current, browser);
  if (choice === "both") deps.replace(moved ? mergeBags(current, question.account) : lines);
  deps.mark(question.owner);
  deps.setUnsaved(moved);
  if (moved) await push(deps, deps.browser(), question.owner);
  return true;
}

/**
 * The page's three moves, one at a time: a meeting never reads the account's bag while a save is
 * on its way (it would take the older copy for news), and saves run in turn, each with the bag
 * as it is when its turn comes, so the last one always holds the latest.
 */
export function syncer(deps: BagDeps) {
  let tail: Promise<unknown> = Promise.resolve();
  const turn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = tail.then(run);
    tail = next.catch(() => undefined);
    return next;
  };
  return {
    meet: () => turn(() => meet(deps)),
    settle: () => turn(() => settleOnly(deps)),
    choose: (question: Question, choice: Choice) => turn(() => choose(deps, question, choice)),
    /** The bag changed in this browser. */
    changed: (): Promise<void> => {
      if (!deps.marker()) return Promise.resolve();
      deps.setUnsaved(true);
      return turn(async () => {
        const owner = deps.marker();
        if (owner && deps.unsaved()) await push(deps, deps.browser(), owner);
      });
    },
  };
}

/** What to call on each change of the browser's bag. */
export const follower = (deps: BagDeps): (() => Promise<void>) => syncer(deps).changed;

// Pages where a question about the bag would cut into something else: a payment, a sign-in, an
// agent's consent, the owner's consoles. It waits for the next page.
const BUSY = /^\/(checkout|sign-in|sign-up|consent|device|back-office|console)(\/|$)/;
export const canAsk = (path: string): boolean => !BUSY.test(path);
