// A sign-in joins the account's bag to the browser's, then every change here reaches the account.
// No piece leaves either bag without the shopper's word, and a store that does not answer changes
// nothing.
// Spec: knowledge/components/account-bag.md
import { describe, expect, test } from "bun:test";
import type { BagLine } from "./bagMerge";
import {
  type BagDeps,
  type BagRead,
  type BagSave,
  canAsk,
  choose,
  follower,
  meet,
  syncer,
} from "./bagSync";

const line = (variantId: string, quantity = 1) => ({ variantId, quantity });
const ADA = "tag-of-ada";
const GRACE = "tag-of-grace";

// One browser and one store: `account` is what the store keeps for whoever is signed in.
function world(start: {
  browser?: BagLine[];
  account?: BagLine[];
  marker?: string;
  unsaved?: boolean;
  signedIn?: string | null;
}) {
  const state = {
    browser: start.browser ?? [],
    account: start.account ?? [],
    marker: start.marker,
    unsaved: start.unsaved ?? false,
    signedIn: start.signedIn === undefined ? ADA : start.signedIn,
    down: false,
    saves: [] as BagLine[][],
    replaced: 0,
  };
  const deps: BagDeps = {
    read: async (): Promise<BagRead> => {
      if (state.down) return { status: "failed" };
      if (!state.signedIn) return { status: "signed_out" };
      return { status: "ok", lines: state.account, owner: state.signedIn };
    },
    save: async (lines, owner): Promise<BagSave> => {
      if (state.down) return "failed";
      if (!state.signedIn) return "signed_out";
      if (owner !== state.signedIn) return "other_account";
      state.saves.push(lines);
      state.account = lines;
      return "ok";
    },
    browser: () => state.browser,
    replace: (lines) => {
      state.browser = lines;
      state.replaced += 1;
    },
    marker: () => state.marker,
    mark: (owner) => {
      state.marker = owner;
    },
    unsaved: () => state.unsaved,
    setUnsaved: (unsaved) => {
      state.unsaved = unsaved;
    },
  };
  return { state, deps };
}

describe("signing in with a bag", () => {
  test("a guest's bag becomes the account's when the account kept none", async () => {
    const { state, deps } = world({ browser: [line("a", 2)] });
    expect(await meet(deps)).toBeUndefined();
    expect(state.account).toEqual([line("a", 2)]);
    expect(state.browser).toEqual([line("a", 2)]);
    expect(state.marker).toBe(ADA);
  });

  test("the account's bag fills an empty browser", async () => {
    const { state, deps } = world({ account: [line("a"), line("b", 3)] });
    expect(await meet(deps)).toBeUndefined();
    expect(state.browser).toEqual([line("a"), line("b", 3)]);
    expect([state.marker, state.saves]).toEqual([ADA, []]);
  });

  test("the same pieces on both sides: marked, nothing moved", async () => {
    const { state, deps } = world({
      account: [line("a"), line("b")],
      browser: [line("b"), line("a")],
    });
    expect(await meet(deps)).toBeUndefined();
    expect([state.marker, state.saves, state.replaced]).toEqual([ADA, [], 0]);
  });

  test("both hold pieces and differ: the shopper is asked and nothing moves yet", async () => {
    const { state, deps } = world({ account: [line("a")], browser: [line("b")] });
    expect(await meet(deps)).toEqual({ account: [line("a")], owner: ADA });
    expect(state.account).toEqual([line("a")]);
    expect(state.browser).toEqual([line("b")]);
    expect(state.marker).toBeUndefined();
  });

  test("signed out: the bag stays and its mark goes", async () => {
    const { state, deps } = world({
      browser: [line("a")],
      marker: ADA,
      unsaved: true,
      signedIn: null,
    });
    expect(await meet(deps)).toBeUndefined();
    expect(state.browser).toEqual([line("a")]);
    expect([state.marker, state.unsaved]).toEqual([undefined, false]);
  });

  test("a store that does not answer changes nothing", async () => {
    const { state, deps } = world({ account: [line("a")], browser: [line("b")], marker: ADA });
    state.down = true;
    expect(await meet(deps)).toBeUndefined();
    expect([state.browser, state.account, state.marker]).toEqual([[line("b")], [line("a")], ADA]);
    const guest = world({ browser: [line("b")] });
    guest.state.down = true;
    await meet(guest.deps);
    expect(guest.state.marker).toBeUndefined();
  });

  test("a save the store refuses leaves the bag unmarked, to try again", async () => {
    const { state, deps } = world({ browser: [line("a")] });
    deps.save = async () => "failed";
    await meet(deps);
    expect([state.marker, state.browser]).toEqual([undefined, [line("a")]]);
  });

  test("another account's mark is not this account's: the question is still asked", async () => {
    const { deps } = world({ account: [line("a")], browser: [line("b")], marker: GRACE });
    expect(await meet(deps)).toEqual({ account: [line("a")], owner: ADA });
  });
});

describe("the shopper's answer", () => {
  const asked = () =>
    world({ account: [line("a", 2), line("c")], browser: [line("b"), line("a")] });

  test("keep both: the new bag first, a same piece added up, in the browser and the account", async () => {
    const { state, deps } = asked();
    const question = await meet(deps);
    expect(await choose(deps, question as NonNullable<typeof question>, "both")).toBe(true);
    const both = [line("b"), line("a", 3), line("c")];
    expect([state.browser, state.account, state.marker]).toEqual([both, both, ADA]);
  });

  test("keep only this bag: the account's earlier pieces go, the browser's bag is untouched", async () => {
    const { state, deps } = asked();
    const question = await meet(deps);
    expect(await choose(deps, question as NonNullable<typeof question>, "only")).toBe(true);
    const only = [line("b"), line("a")];
    expect([state.browser, state.account, state.replaced, state.marker]).toEqual([
      only,
      only,
      0,
      ADA,
    ]);
  });

  test("an answer the store did not keep changes neither bag and is asked again", async () => {
    for (const choice of ["both", "only"] as const) {
      const { state, deps } = asked();
      const question = await meet(deps);
      state.down = true;
      expect(await choose(deps, question as NonNullable<typeof question>, choice)).toBe(false);
      expect(state.browser).toEqual([line("b"), line("a")]);
      expect(state.account).toEqual([line("a", 2), line("c")]);
      expect(state.marker).toBeUndefined();
      state.down = false;
      expect(await meet(deps)).toEqual(question);
    }
  });

  test("an answer after another tab already answered joins nothing twice", async () => {
    const { state, deps } = asked();
    const question = (await meet(deps)) as NonNullable<Awaited<ReturnType<typeof meet>>>;
    expect(await choose(deps, question, "both")).toBe(true);
    const joined = [line("b"), line("a", 3), line("c")];
    // The second tab still holds the question it was given before the first answered.
    expect(await choose(deps, question, "both")).toBe(true);
    expect(await choose(deps, question, "only")).toBe(true);
    expect([state.browser, state.account, state.saves.length]).toEqual([joined, joined, 1]);
  });

  test("an answer given after another account signed in reaches no bag", async () => {
    const { state, deps } = asked();
    const question = await meet(deps);
    state.signedIn = GRACE;
    state.account = [];
    expect(await choose(deps, question as NonNullable<typeof question>, "both")).toBe(false);
    expect([state.account, state.marker]).toEqual([[], undefined]);
  });
});

describe("the account's bag afterwards", () => {
  test("every change in the browser reaches the account", async () => {
    const { state, deps } = world({ browser: [line("a")], account: [line("a")], marker: ADA });
    const changed = follower(deps);
    state.browser = [line("a", 2)];
    await changed();
    expect([state.account, state.unsaved]).toEqual([[line("a", 2)], false]);
    state.browser = [];
    await changed();
    expect(state.account).toEqual([]);
  });

  test("a guest's changes are saved nowhere", async () => {
    const { state, deps } = world({ browser: [line("a")], signedIn: null });
    await follower(deps)();
    expect([state.saves, state.unsaved]).toEqual([[], false]);
  });

  test("quick changes are saved in turn and the account ends on the last", async () => {
    const { state, deps } = world({ browser: [line("a")], account: [line("a")], marker: ADA });
    const slow = deps.save;
    deps.save = async (lines, owner) => {
      await new Promise((done) => setTimeout(done, 5));
      return slow(lines, owner);
    };
    const changed = follower(deps);
    state.browser = [line("a", 2)];
    const first = changed();
    state.browser = [line("a", 3)];
    const second = changed();
    await Promise.all([first, second]);
    expect(state.account).toEqual([line("a", 3)]);
    expect(state.unsaved).toBe(false);
  });

  test("a change the store missed is sent at the next visit instead of being overwritten", async () => {
    const { state, deps } = world({ browser: [line("a")], account: [line("a")], marker: ADA });
    state.down = true;
    state.browser = [line("a"), line("b")];
    await follower(deps)();
    expect(state.unsaved).toBe(true);
    state.down = false;
    await meet(deps);
    expect(state.account).toEqual([line("a"), line("b")]);
    expect([state.browser, state.unsaved]).toEqual([[line("a"), line("b")], false]);
  });

  test("another browser moved the account's bag: this one opens on it", async () => {
    const { state, deps } = world({
      browser: [line("a")],
      account: [line("a"), line("z")],
      marker: ADA,
    });
    await meet(deps);
    expect(state.browser).toEqual([line("a"), line("z")]);
    expect(state.saves).toEqual([]);
  });

  test("a session that ended or changed account stops the saving and drops the mark", async () => {
    const out = world({ browser: [line("a")], account: [line("a")], marker: ADA });
    out.state.signedIn = null;
    out.state.browser = [line("b")];
    await follower(out.deps)();
    expect([out.state.marker, out.state.unsaved, out.state.account]).toEqual([
      undefined,
      false,
      [line("a")],
    ]);

    const swapped = world({ browser: [line("a")], account: [], marker: ADA, signedIn: GRACE });
    swapped.state.browser = [line("b")];
    await follower(swapped.deps)();
    expect([swapped.state.marker, swapped.state.account]).toEqual([undefined, []]);
  });
});

describe("changes that cross a save or a read", () => {
  const slowly = (deps: BagDeps, gate: Promise<void>) => {
    const save = deps.save;
    deps.save = async (lines, owner) => {
      await gate;
      return save(lines, owner);
    };
  };

  test("a piece added while the first save is on its way is kept and saved", async () => {
    const { state, deps } = world({ browser: [line("a")] });
    let open = () => {};
    slowly(
      deps,
      new Promise<void>((done) => {
        open = done;
      }),
    );
    const sync = syncer(deps);
    const met = sync.meet();
    await Promise.resolve();
    await Promise.resolve();
    // Not marked yet, so this change has no save of its own.
    state.browser = [line("a"), line("b")];
    await sync.changed();
    open();
    await met;
    // The first save left with the bag as it was: the change crossed it.
    expect(state.saves).toEqual([[line("a")], [line("a"), line("b")]]);
    expect(state.account).toEqual([line("a"), line("b")]);
    expect(state.unsaved).toBe(false);
    await sync.meet();
    expect(state.browser).toEqual([line("a"), line("b")]);
  });

  test("a meeting never takes the account's older copy over a change being saved", async () => {
    const { state, deps } = world({ browser: [line("a")], account: [line("a")], marker: ADA });
    let open = () => {};
    slowly(
      deps,
      new Promise<void>((done) => {
        open = done;
      }),
    );
    const sync = syncer(deps);
    state.browser = [line("a"), line("b")];
    const saved = sync.changed();
    const met = sync.meet();
    open();
    await Promise.all([saved, met]);
    expect(state.browser).toEqual([line("a"), line("b")]);
    expect(state.account).toEqual([line("a"), line("b")]);
    expect(state.replaced).toBe(0);
  });

  test("a change made while the answer is saved is kept with it", async () => {
    for (const choice of ["both", "only"] as const) {
      const { state, deps } = world({ account: [line("a")], browser: [line("b")] });
      const sync = syncer(deps);
      const question = (await sync.meet()) as NonNullable<Awaited<ReturnType<typeof meet>>>;
      let open = () => {};
      slowly(
        deps,
        new Promise<void>((done) => {
          open = done;
        }),
      );
      const answered = sync.choose(question, choice);
      await Promise.resolve();
      state.browser = [line("b"), line("c")];
      open();
      expect(await answered).toBe(true);
      const kept = choice === "both" ? [line("b"), line("c"), line("a")] : [line("b"), line("c")];
      expect([state.browser, state.account, state.unsaved]).toEqual([kept, kept, false]);
      expect(state.saves.length).toBe(2);
    }
  });
});

describe("where the question may be put", () => {
  test("not over a payment, a sign-in, a consent or a console", () => {
    for (const path of ["/", "/shop", "/cart", "/account", "/products/velune-trench", "/checkouts"])
      expect(canAsk(path)).toBe(true);
    for (const path of [
      "/checkout",
      "/checkout/chk_1",
      "/sign-in",
      "/sign-up",
      "/consent",
      "/device",
      "/back-office",
      "/console/sessions",
    ])
      expect(canAsk(path)).toBe(false);
  });
});
