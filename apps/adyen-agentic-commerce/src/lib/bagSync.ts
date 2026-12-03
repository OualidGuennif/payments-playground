// Spec: knowledge/components/account-bag.md
// What the page does with the account's bag: join it to the browser's when a shopper signs in,
// then keep the account's copy on every change. Everything it touches comes in as `deps`, so the
// rules run in tests without a browser or a server.
import { type BagLine, joining, mergeBags, sameBag } from "./bagMerge";

export type BagRead =
  | { status: "ok"; lines: BagLine[]; owner: string }
  | { status: "signed_out" }
  | { status: "failed" };

// other_account: the session is no longer the account this browser's bag is marked for.
export type BagSave = "ok" | "signed_out" | "other_account" | "failed";

export type BagDeps = {
  read(): Promise<BagRead>;
  /** `owner`: the account the browser believes it saves for; the store refuses another's. */
  save(lines: BagLine[], owner: string): Promise<BagSave>;
  browser(): BagLine[];
  replace(lines: BagLine[]): void;
  /** The tag of the account this browser's bag belongs to, if any. */
  marker(): string | undefined;
  mark(owner: string | undefined): void;
  /** A change made here that the account has not confirmed yet. */
  unsaved(): boolean;
  setUnsaved(unsaved: boolean): void;
};

export type Question = { account: BagLine[]; owner: string };

function forget(deps: BagDeps): void {
  deps.mark(undefined);
  deps.setUnsaved(false);
}

// The browser's bag goes to the account; the mark and the flag follow the store's answer. A
// change made while the save was in flight (before the bag was marked, nothing else follows it)
// is saved in its turn, so the account never ends on an older bag than the browser's.
async function push(deps: BagDeps, lines: BagLine[], owner: string, again = 2): Promise<BagSave> {
  const result = await deps.save(lines, owner);
  if (result === "ok") {
    deps.mark(owner);
    const current = deps.browser();
    const moved = !sameBag(lines, current);
    deps.setUnsaved(moved);
    if (moved && again > 0) return push(deps, current, owner, again - 1);
  } else if (result !== "failed") forget(deps);
  return result;
}

/**
 * A page load or a session change: the two bags meet. Answers the question to put to the shopper
 * when both hold pieces and differ; everything else is settled here without a word.
 */
export async function meet(deps: BagDeps): Promise<Question | undefined> {
  const answer = await deps.read();
  if (answer.status === "signed_out") return void forget(deps);
  if (answer.status !== "ok") return undefined;
  const { lines: account, owner } = answer;
  const browser = deps.browser();
  if (deps.marker() === owner) {
    // Already this account's bag. A change made here and not saved yet wins; otherwise the
    // account's copy does, since another browser may have moved it.
    if (sameBag(account, browser)) deps.setUnsaved(false);
    else if (deps.unsaved()) await push(deps, browser, owner);
    else deps.replace(account);
    return undefined;
  }
  const how = joining(account, browser);
  if (how === "ask") return { account, owner };
  if (how === "save") await push(deps, browser, owner);
  else {
    if (how === "take") deps.replace(account);
    deps.mark(owner);
    deps.setUnsaved(false);
  }
  return undefined;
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
  const result = await deps.save(lines, question.owner);
  if (result !== "ok") return false;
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
