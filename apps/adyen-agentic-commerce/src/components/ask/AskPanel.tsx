"use client";
// Spec: knowledge/components/ask-agent.md
// The Personal Shopper: a 440 px rail from 1024 px (the page makes room), a sheet of 88 or 96 % of
// the screen below, full screen on demand, or minimised to a bar while the answer, the voice call
// and the widget keep running. Cmd or Ctrl+K opens it on the composer. It shows what the server answers and nothing more: no score, verdict,
// model or cost ever reaches it.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon, SHOPPER_NAME, SPARK } from "./AskIcon";
import { AskText } from "./AskText";
import { MuteButton, useVoice, VoiceButton, VoicePanel } from "./AskVoice";
import { SESSION_EVENT } from "@/components/AccountMenu";
import { ExpressPay } from "@/components/ExpressPay";
import { useVisualViewport } from "@/components/ChatOverlayModal";
import { closeHeaderMenus } from "@/components/useHeaderMenu";
import { followBag, holdInChat, readCart, useCart } from "@/lib/client";
import { money } from "@/lib/money";
import { openablePage } from "@/lib/storePages";
import {
  ASK_ABOUT_EVENT,
  askCall,
  askState,
  savedAskState,
  sendMessage,
  setAskState,
  useAskState,
} from "./askClient";
import {
  afterNavigation,
  afterPage,
  type AskMessage,
  distinctWidgets,
  expressPrice,
  firstExpressAsk,
  expressShown,
  endedText,
  type Fed,
  keptTaps,
  launcherNext,
  joinedCatalog,
  oneWidget,
  pageHelp,
  preview,
  BAG_URI,
  chatAction,
  type SeenTotal,
  type SessionView,
  shortcutNext,
  sheetOf,
  shownMessages,
  siteBagOf,
  stageLabel,
  stillAtEnd,
  TAPS_KEY,
  tapsToKeep,
  veluneOf,
  voicePage,
  widgetLine,
} from "./askLogic";
import { ChatBudgetModal, ChatCardSaveModal, ChatNewModal, ChatStepUpModal } from "./ChatOverlays";
import { WidgetFrame } from "./WidgetFrame";

// Pages where the assistant has no place: the owner's tools, the consent screens and the pages
// where a password is typed (in the connect step its backdrop would cover the one card).
const HIDDEN = [
  "/console",
  "/back-office",
  "/consent",
  "/device",
  "/oauth",
  "/sign-in",
  "/sign-up",
];
const hiddenOn = (path: string) => HIDDEN.some((p) => path === p || path.startsWith(`${p}/`));
const MAX_CHARS = 1000;
const DOCKS = "(min-width: 1024px)";

// What opens above the chat (ADR-021). No payment sheet any more (owner, 2026-12-02): the express
// wallets are drawn in the chat, and every other method is on the checkout page.
type Overlay =
  | { kind: "card"; checkoutId: string }
  | { kind: "budget"; checkoutId: string; mode: "connect" | "raise" }
  | { kind: "step-up" }
  | { kind: "new" };

const EXPAND = "M14 4h6v6 M10 20H4v-6 M20 4l-7 7 M4 20l7-7";
const COLLAPSE = "M4 14h6v6 M20 10h-6V4 M10 14l-7 7 M14 10l7-7";
const CLOSE = "M6 6l12 12 M18 6L6 18";
const MINIMISE = "M6 9l6 6 6-6";
const RESTORE = "M6 15l6-6 6 6";
const NEW = "M12 5v14 M5 12h14";
const SEND = "M12 19V5 M6 11l6-6 6 6";

export function AskLauncher() {
  const pathname = usePathname();
  const state = useAskState();
  if (hiddenOn(pathname)) return null;
  return (
    <button
      type="button"
      id="ask-launcher"
      className="btn-ghost mr-1 w-11 shrink-0 gap-1.5 px-0 py-1.5 sm:w-auto sm:px-3.5"
      aria-expanded={state === "open"}
      aria-controls="ask-panel"
      aria-keyshortcuts="Meta+K Control+K"
      title={`Ask ${SHOPPER_NAME}, your Personal Shopper (Ctrl+K or ⌘K)`}
      onClick={() => setAskState(launcherNext(state))}
    >
      <Icon d={SPARK} />
      <span className="sr-only whitespace-nowrap sm:not-sr-only">
        Ask {SHOPPER_NAME}
        <span className="sr-only">, your Personal Shopper</span>
      </span>
    </button>
  );
}

// `widget` is the conversation's one widget when this message is its home; any other message that
// showed one keeps a line saying so.
function Bubble({ message, widget }: { message: AskMessage; widget?: ReactNode }) {
  if (message.role === "note")
    return <li className="text-center text-xs text-muted">{message.text}</li>;
  if (message.role === "shopper")
    return (
      <li className="ml-auto max-w-[min(85%,36rem)] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-sm text-paper [overflow-wrap:anywhere]">
        <span className="sr-only">You: </span>
        {message.text}
      </li>
    );
  return (
    <li className="space-y-3">
      <div className="max-w-[min(92%,44rem)] rounded-2xl rounded-bl-md border border-line bg-card px-3.5 py-2.5">
        <span className="sr-only">Personal Shopper: </span>
        <AskText text={message.text} />
      </div>
      {widget ??
        distinctWidgets(message.widgets).map((w) => (
          <p key={w.resourceUri} className="text-xs text-muted">
            {widgetLine(w.resourceUri)}
          </p>
        ))}
    </li>
  );
}

export function AskPanel() {
  const pathname = usePathname();
  const router = useRouter();
  const state = useAskState();
  const open = state === "open";
  const minimised = state === "minimised";
  const shown = state !== "closed";
  const [wide, setWide] = useState(false);
  const [view, setView] = useState<SessionView>();
  const [messages, setMessages] = useState<AskMessage[]>([]);
  // The widget's own answers (taps, the receipt email), newest per kind, until a new conversation.
  const [taps, setTaps] = useState<Fed[]>([]);
  const [status, setStatus] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [draft, setDraft] = useState("");
  const { count: bagCount, lines: siteLines } = useCart();
  const busy = useRef(false);
  const viewNow = useRef<SessionView>(undefined);
  const panel = useRef<HTMLElement>(null);
  const restore = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // On a phone the sheet follows the visual viewport (globals.css, `#ask-panel[data-sheet]`): the iOS
  // keyboard moves it, never the layout one, so a sheet held to the page's bottom sat under the
  // keyboard (owner's iPhone, 2026-11-30). A conversation read to its end stays at its end when
  // the keyboard shortens it.
  const atEnd = useRef(true);
  const sized = useRef({ scrollHeight: 0, clientHeight: 0 });
  const keepEnd = useCallback(() => {
    const box = list.current;
    if (!box || !atEnd.current) return;
    box.scrollTop = box.scrollHeight;
  }, []);
  const listed = shown && !hiddenOn(pathname);
  // Where the page stood when the sheet opened, or where Next put the page a link opened under it.
  // It cannot scroll under an open sheet on a phone (globals.css), but iOS scrolls it anyway to
  // bring the focused composer into view and leaves it there once the keyboard is down, so the page
  // jumped behind the chat (iPhone simulator, Safari, address bar at the top, 2026-11-30). Only a
  // keyboard that came up over a phone sheet puts it back: when it goes down, or when the sheet
  // closes or minimises first. A docked rail or a minimised bar leaves the page free to scroll, so
  // the shopper's own scroll is never undone.
  const pageTop = useRef(0);
  const rewind = useRef(false);
  const putBack = useCallback(() => {
    if (rewind.current && window.scrollY !== pageTop.current) window.scrollTo(0, pageTop.current);
    rewind.current = false;
  }, []);
  const keyboardDown = useCallback(() => {
    const root = document.documentElement;
    if (root.dataset.askKeyboard === undefined) return;
    delete root.dataset.askKeyboard;
    putBack();
  }, [putBack]);
  // The iOS keyboard is up when the visual viewport falls well short of the layout one: the page
  // then hides behind an open sheet (globals.css), since Safari paints it under its own bars.
  const followViewport = useCallback(() => {
    keepEnd();
    const viewport = window.visualViewport;
    const root = document.documentElement;
    if (viewport && window.innerHeight - viewport.height > 120) {
      if (root.dataset.askKeyboard === undefined) {
        const sheet = panel.current?.dataset.sheet;
        rewind.current =
          (sheet === "open" || sheet === "wide") && !window.matchMedia(DOCKS).matches;
      }
      root.dataset.askKeyboard = "";
    } else keyboardDown();
  }, [keepEnd, keyboardDown]);
  useVisualViewport(panel, listed, followViewport);
  // A new page starts where Next put it, never at the last page's offset; this runs before the
  // effect below, so a page that hides the panel is not moved either.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new path takes the page's place again
  useEffect(() => {
    pageTop.current = window.scrollY;
    rewind.current = false;
  }, [pathname]);
  useEffect(() => {
    if (!listed) keyboardDown();
  }, [listed, keyboardDown]);
  useEffect(() => {
    if (!open) putBack();
  }, [open, putBack]);
  // Opening shows the latest message; content that then grows under a reader at the end (a
  // widget's frame taking its height) keeps them there, as a messaging app does.
  useEffect(() => {
    const content = list.current?.firstElementChild;
    if (!open || !listed || !content) return;
    pageTop.current = window.scrollY;
    atEnd.current = true;
    const watch = new ResizeObserver(() => keepEnd());
    watch.observe(content);
    return () => watch.disconnect();
  }, [open, listed, keepEnd]);
  useEffect(() => {
    viewNow.current = view;
  }, [view]);

  useEffect(() => {
    const saved = savedAskState();
    if (saved !== "closed") setAskState(saved);
  }, []);

  // Reads the session; the transcript is replaced only when asked (opening, a new page).
  const load = useCallback(async (withMessages: boolean) => {
    const answer = await askCall<SessionView>("/session");
    if (!answer.data) {
      setNotice(answer.message);
      return;
    }
    setView(answer.data);
    if (!withMessages) return;
    setMessages(answer.data.messages);
    // An empty transcript is a new or ended conversation: the old widget's taps go with it.
    if (answer.data.messages.length === 0) setTaps([]);
  }, []);

  // A tap in the widget (Bag, Checkout, Pay) ends with the chat's end in view once the frame has
  // its new height (owner, 2026-11-30): the next thing to do sits at the bottom.
  const lastTap = useRef(0);
  // What the widget shows now, for the page "Show more" adds to it (`joinedCatalog`).
  const feedNow = useRef<Fed[]>([]);
  const onResult = useCallback((fed: Fed, more = false) => {
    lastTap.current = Date.now();
    const shown = more ? feedNow.current.find((x) => x.resourceUri === fed.resourceUri) : undefined;
    const kept = shown
      ? { ...fed, structuredContent: joinedCatalog(shown.structuredContent, fed.structuredContent) }
      : fed;
    setTaps((t) => [...t.filter((x) => x.resourceUri !== kept.resourceUri), kept]);
  }, []);
  // The first run reads the taps this tab kept before a reload; every later change keeps them.
  const tapsRead = useRef(false);
  useEffect(() => {
    try {
      if (!tapsRead.current) {
        tapsRead.current = true;
        const kept = keptTaps(sessionStorage.getItem(TAPS_KEY));
        if (kept.length) setTaps(kept);
        return;
      }
      sessionStorage.setItem(TAPS_KEY, tapsToKeep(taps));
    } catch {
      /* private mode: the taps last until a reload */
    }
  }, [taps]);
  const followTap = useCallback(() => {
    if (Date.now() - lastTap.current > 2_500) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(
      () => bottom.current?.scrollIntoView({ block: "end", behavior: still ? "auto" : "smooth" }),
      320,
    );
  }, []);

  // Opening, and every page change while shown: signing in or out changes the session.
  useEffect(() => {
    if (shown && pathname && !busy.current) void load(true);
  }, [shown, pathname, load]);

  // A page's "Ask" button sends its question at once, after the conversation so far (owner,
  // 2026-11-30: it used to wait in the composer). Busy while the transcript is read, so the
  // opening's own read cannot replace the question once it shows; a refusal puts it back in the
  // composer with the reason.
  const sendNow = useRef<(text: string) => Promise<string | undefined>>(undefined);
  useEffect(() => {
    const ask = async (event: Event) => {
      const text = (event as CustomEvent<unknown>).detail;
      if (typeof text !== "string") return;
      // A second tap while the first is still on its way waits in the composer, never lost.
      if (busy.current) return setDraft(text.slice(0, MAX_CHARS));
      busy.current = true;
      await load(true);
      busy.current = false;
      const refused = await sendNow.current?.(text);
      if (refused) setDraft(text.slice(0, MAX_CHARS));
    };
    window.addEventListener(ASK_ABOUT_EVENT, ask);
    return () => window.removeEventListener(ASK_ABOUT_EVENT, ask);
  }, [load]);

  // Cmd or Ctrl+K, from anywhere the panel may show.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "k" || hiddenOn(window.location.pathname)) return;
      event.preventDefault();
      const next = shortcutNext(askState(), document.activeElement === input.current);
      setAskState(next.state);
      if (next.focus) requestAnimationFrame(() => input.current?.focus());
      else document.getElementById("ask-launcher")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Below 1024 px a product or checkout page shows whole: the sheet steps aside to its bar.
  useEffect(() => {
    const next = afterNavigation(askState(), window.matchMedia(DOCKS).matches, pathname);
    if (next !== askState()) setAskState(next);
  }, [pathname]);

  // A sign-in or sign-out on this page (the header, the receipt block) or in another tab: the
  // panel reads the session again, so it never asks a signed-in shopper who they are.
  useEffect(() => {
    if (!shown) return;
    const again = () => {
      if (!busy.current) void load(false);
    };
    const visible = () => {
      if (document.visibilityState === "visible") again();
    };
    window.addEventListener(SESSION_EVENT, again);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener(SESSION_EVENT, again);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [shown, load]);

  // The page makes room for the docked panel on wide screens (globals.css).
  useEffect(() => {
    const root = document.documentElement;
    if (open && !wide && !hiddenOn(pathname)) root.dataset.ask = "docked";
    else if (minimised && !hiddenOn(pathname)) root.dataset.ask = "minimised";
    else delete root.dataset.ask;
    return () => {
      delete root.dataset.ask;
    };
  }, [open, minimised, wide, pathname]);

  useEffect(() => {
    if (minimised) restore.current?.focus();
    if (!open) return;
    // The open panel never sits over an open header menu (storefront spec, Layers).
    closeHeaderMenus();
    if (window.matchMedia(DOCKS).matches) input.current?.focus();
    else panel.current?.focus();
  }, [open, minimised]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every new message or status.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  const close = () => {
    setAskState("closed");
    setWide(false);
    document.getElementById("ask-launcher")?.focus();
  };

  const minimise = () => {
    setAskState("minimised");
    setWide(false);
  };
  // "Make it bigger" lasts while the panel is open: the header's button, Cmd/Ctrl+K and a product
  // or checkout page below 1024 px minimise it without minimise(), and it reopens at its usual size.
  useEffect(() => {
    if (!open) setWide(false);
  }, [open]);

  // A page the agent named opens in place once its answer shows, if the browser's own check of
  // the store's pages agrees (spec invariant 21); below 1024 px the panel then steps aside.
  const showPage = useCallback(
    (path: string) => {
      setWide(false);
      const docks = window.matchMedia(DOCKS).matches;
      setAskState(afterPage(askState(), docks));
      router.push(path);
    },
    [router],
  );
  const openPage = useCallback(
    (page: string) => {
      const path = openablePage(page, window.location.origin);
      if (path) showPage(path);
    },
    [showPage],
  );

  // The checkout card's actions (ADR-020, ADR-021) open overlays above the chat; afterwards the
  // panel reads the session and the checkout again where it is. A signed-in shopper's checkout
  // without an email becomes the account's at once.
  const [overlay, setOverlay] = useState<Overlay>();
  const overlayNow = useRef<Overlay>(undefined);
  overlayNow.current = overlay;
  const stepUpDone = useRef<(confirmed: boolean) => void>(undefined);
  const fedBag = useCallback(
    (result: unknown) => {
      const r = result as { structuredContent?: unknown } | null | undefined;
      if (typeof r !== "object" || r === null || r.structuredContent === undefined) return false;
      onResult({ resourceUri: BAG_URI, structuredContent: r.structuredContent, at: Date.now() });
      return true;
    },
    [onResult],
  );
  const refreshCheckout = useCallback(
    async (checkoutId: string) => {
      await load(false);
      const fresh = await askCall<{ result: unknown }>("/widget", {
        name: "get_checkout",
        arguments: { id: checkoutId },
      });
      fedBag(fresh.data?.result);
    },
    [load, fedBag],
  );
  // The account takes a checkout it has no email on (the bag's Pay, signed in): true once the
  // store answered with the bag.
  const claim = useCallback(
    async (checkoutId: string) => {
      const answer = await askCall<{ result: unknown }>("/checkout-claim", {
        checkoutId,
        applyWelcomeOffer: true,
      });
      if (fedBag(answer.data?.result)) {
        void load(false);
        return true;
      }
      setNotice(answer.message ?? "The store could not take this checkout. Try again.");
      return false;
    },
    [fedBag, load],
  );
  // Express checkout in the chat: the checkout whose wallets are shown in the bag's card, and
  // whether one of them is paying (`expressShown`).
  const [express, setExpress] = useState<string>();
  const expressPaying = useRef(false);
  const expressPriced = useRef("");
  useEffect(() => {
    // The bag page draws no wallets of its own for this checkout while the chat shows them.
    holdInChat(express, expressPaying.current);
    return () => holdInChat(undefined);
  }, [express]);
  // Checkouts read again since this load, on their wallets' first ask (`firstExpressAsk`).
  const expressRead = useRef(new Set<string>());
  const fromWidget = useCallback(
    async (path: string) => {
      const action = chatAction(path);
      if (!action) return showPage(path);
      const { checkoutId } = action;
      if (action.kind === "express") {
        // A signed-in shopper's checkout becomes the account's first: its contact is known, so
        // the wallet is asked for none.
        if (viewNow.current?.signedIn && !(await claim(checkoutId))) return;
        if (firstExpressAsk(expressRead.current, checkoutId)) void refreshCheckout(checkoutId);
        return setExpress((open) => expressShown(open, checkoutId, expressPaying.current));
      }
      // Saving a card or a budget is an account's: a guest goes to the checkout page instead.
      if (!viewNow.current?.signedIn) return showPage(`/checkout/${checkoutId}`);
      if (action.kind === "budget")
        return setOverlay({ kind: "budget", checkoutId, mode: action.mode });
      setOverlay({ kind: "card", checkoutId });
    },
    [showPage, claim, refreshCheckout],
  );
  // What an answer asked to open (spec invariants 21 and 23): a store page, the checkout page
  // among them, or one of the chat's own actions.
  const agentPage = useCallback(
    (page: string) => (chatAction(page) ? void fromWidget(page) : openPage(page)),
    [fromWidget, openPage],
  );
  const afterOverlay = (checkoutId: string) => {
    setOverlay(undefined);
    void refreshCheckout(checkoutId);
  };
  // A chat payment without a recent proof (401 step_up_required): the confirmation opens, and the
  // widget sends the same payment again once it is given.
  const askStepUp = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        stepUpDone.current?.(false);
        stepUpDone.current = resolve;
        setOverlay({ kind: "step-up" });
      }),
    [],
  );
  const stepUpEnded = (confirmed: boolean) => {
    const done = stepUpDone.current;
    stepUpDone.current = undefined;
    setOverlay(undefined);
    done?.(confirmed);
    if (confirmed) void load(false);
  };

  // The last total the shopper has had in view: what a typed or a voiced "yes" agrees to (spec
  // invariant 2). Kept while minimised, since the server refuses one that changed; the ref is read
  // when a message is sent, the state tells a call each new one.
  const [seen, setSeen] = useState<SeenTotal>();
  const seenNow = useRef<SeenTotal>(undefined);
  const onSeen = useCallback((total: SeenTotal | undefined) => {
    seenNow.current = total;
    setSeen(total);
  }, []);

  const startNew = useCallback(async (): Promise<string | undefined> => {
    const answer = await askCall<SessionView>("/session", {});
    if (!answer.data) {
      setNotice(answer.message);
      return answer.message;
    }
    setView(answer.data);
    setMessages([]);
    setTaps([]);
    onSeen(undefined);
    setNotice(undefined);
    // The wallets belonged to the conversation that showed their bag.
    expressPaying.current = false;
    setExpress(undefined);
    return undefined;
  }, [onSeen]);

  const voice = useVoice({
    view,
    shown: shown && !hiddenOn(pathname),
    begin: startNew,
    onUnlocked: () => void load(false),
  });
  const calling = voice.calling;

  // A voiced answer's page opens once, as a typed answer's does (spec invariant 21). `callFrom`
  // is the newest stored message's time when the call began, read from the server, whose clock
  // stamps every stored message: nothing older ever opens, and nothing opens before it is known.
  const callFrom = useRef<number>(undefined);
  const openedPages = useRef(new Set<number>());
  useEffect(() => {
    callFrom.current = undefined;
    if (!calling) return;
    let live = true;
    void askCall<SessionView>("/session").then((answer) => {
      if (live && answer.data) callFrom.current = answer.data.messages.at(-1)?.at ?? 0;
    });
    return () => {
      live = false;
    };
  }, [calling]);
  useEffect(() => {
    if (callFrom.current === undefined) return;
    const { page, seen } = voicePage(messages, callFrom.current, openedPages.current);
    for (const at of seen) openedPages.current.add(at);
    if (page) agentPage(page);
  }, [messages, agentPage]);
  // During a voice call the conversation fills from the server: each voiced turn is a message.
  useEffect(() => {
    if (!calling) return;
    const timer = setInterval(() => void load(true), 3_000);
    return () => {
      clearInterval(timer);
      void load(true);
    };
  }, [calling, load]);

  // What this tab shows: the conversation's one widget.
  const one = oneWidget(shownMessages(messages), taps);
  feedNow.current = one?.feed ?? [];

  // A voiced turn has no typed message to carry the page, the site's bag and the total seen, so the
  // call is told them when it starts and each time they change; the call may not be registered yet
  // at the first try.
  // biome-ignore lint/correctness/useExhaustiveDependencies: siteLines is the trigger; the site's bag is read at the time of sending.
  useEffect(() => {
    if (!calling) return;
    let live = true;
    void (async () => {
      for (let tries = 0; live && tries < 3; tries += 1) {
        const answer = await askCall("/voice/facts", {
          page: pathname,
          bag: readCart(),
          shown: seen,
        });
        if (answer.error !== "no_call") return;
        await new Promise((resolve) => setTimeout(resolve, 1_500));
      }
    })();
    return () => {
      live = false;
    };
  }, [calling, pathname, siteLines, seen]);

  // One message through the whole pipeline; the answer streams its progress, then one final.
  const send = useCallback(
    async (raw: string): Promise<string | undefined> => {
      const text = raw.trim().slice(0, MAX_CHARS);
      if (!text) return "Write a message first.";
      if (busy.current) return "Your Personal Shopper is still answering.";
      busy.current = true;
      // Read before anything is awaited: what the shopper had seen when they sent it.
      const agreed = seenNow.current;
      setNotice(undefined);
      if (viewNow.current?.state === "ended") {
        const refused = await startNew();
        if (refused) {
          busy.current = false;
          return refused;
        }
      }
      const at = Date.now();
      setMessages((m) => [...m, { role: "shopper", text, widgets: [], at }]);
      setStatus(stageLabel("gate"));
      let settled = false;
      const answer = await sendMessage(
        text,
        pathname,
        (event) => {
          if (event.type === "stage") setStatus(stageLabel(event.stage));
          else if (event.type === "tool" && event.phase === "start")
            setStatus(event.label ?? "Asking the store…");
          else if (event.type === "final") {
            settled = true;
            setMessages((m) => [
              ...m,
              { role: "assistant", text: event.text, widgets: event.widgets, at: Date.now() },
            ]);
            if (event.page) agentPage(event.page);
          } else if (event.type === "error") {
            settled = true;
            setNotice("Your Personal Shopper could not answer this time. Please try again.");
          }
        },
        // The site's bag rides along; the server checks each line against the catalogue.
        readCart(),
        agreed,
      );
      busy.current = false;
      setStatus(undefined);
      if (answer.error) {
        // Not taken: the words go back to the composer.
        setMessages((m) => m.filter((x) => !(x.role === "shopper" && x.at === at)));
        setNotice(answer.message);
        if (answer.error === "session_ended" || answer.error === "session_locked")
          setView((v) =>
            v
              ? {
                  ...v,
                  state: answer.error === "session_locked" ? "locked" : "ended",
                  reason: answer.reason,
                }
              : v,
          );
        return answer.message ?? "The message was not sent.";
      }
      if (!settled)
        setNotice("Your Personal Shopper could not answer this time. Please try again.");
      void load(false);
      return undefined;
    },
    [pathname, startNew, load, agentPage],
  );

  sendNow.current = send;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft;
    if (!text.trim() || busy.current) return;
    setDraft("");
    if (await send(text)) setDraft(text);
  };

  const onKeys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  // The site's bag follows the widget's, once per new bag: the tab remembers the last one followed,
  // so a transcript reloaded on another page never undoes a change the shopper made on the site.
  const followed = siteBagOf(feedNow.current);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the bag's content.
  useEffect(() => {
    if (!followed) return;
    // A bag paid in the chat spent from the budget: the header's "€X left" reads it again.
    if (followed.paid) void load(false);
    const KEY = "velune-bag-followed";
    try {
      if (sessionStorage.getItem(KEY) === followed.key) return;
      sessionStorage.setItem(KEY, followed.key);
    } catch {
      /* private mode: follow every time */
    }
    followBag(followed);
  }, [followed?.key]);

  if (!shown || hiddenOn(pathname)) return null;

  const visible = shownMessages(messages);
  // The wallets are drawn again, on a new Adyen session, when their bag's lines or total change.
  const pricedNow = express && one ? expressPrice(one.feed, express) : undefined;
  if (pricedNow) expressPriced.current = pricedNow;
  const unavailable = view !== undefined && !view.available;
  const locked = view?.state === "locked";
  const ended = view?.state === "ended";
  const until =
    view?.state === "active" && view.endsAt
      ? `Open until ${new Date(view.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
      : "Answers can be wrong; check before you pay.";
  const velune = veluneOf(view, bagCount, express);
  // A bar is never big, however it was minimised (sheetOf, tested), so its size, its frame and the
  // page lock in globals.css all follow one name.
  const sheet = sheetOf(state, wide);
  // Enlarged, the chat grows with a large screen (owner, 2026-11-30): the carousel shows more
  // cards, while the text bubbles keep a readable line.
  const inner = sheet === "wide" ? "mx-auto w-full max-w-3xl xl:max-w-5xl 2xl:max-w-6xl" : "";
  const help = pageHelp(pathname);
  const chips = !unavailable && !locked && !ended && !calling && (
    <ul className="flex flex-wrap gap-2" aria-label="Suggested questions">
      {help.chips.map((chip) => (
        <li key={chip}>
          <button
            type="button"
            className="chip text-left"
            onClick={() => void send(chip)}
            disabled={status !== undefined}
          >
            {chip}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {open && !wide && (
        <button
          type="button"
          aria-label="Close your Personal Shopper"
          tabIndex={-1}
          className="fixed inset-0 z-[45] bg-scrim/30 lg:hidden"
          onClick={close}
        />
      )}
      <aside
        id="ask-panel"
        ref={panel}
        data-sheet={sheet}
        tabIndex={-1}
        aria-labelledby="ask-title"
        onKeyDown={(event) => event.key === "Escape" && open && minimise()}
        className={`velune-glass fixed ${minimised ? "z-30" : "z-50"} flex flex-col shadow-2xl outline-none ${
          sheet === "wide"
            ? "inset-x-0 bottom-0 h-[96dvh] rounded-t-3xl border-t border-line lg:inset-0 lg:h-auto lg:rounded-none lg:border-0"
            : minimised
              ? "inset-x-3 bottom-3 max-h-[60dvh] rounded-3xl border border-line lg:inset-x-auto lg:right-4 lg:bottom-4 lg:w-[380px]"
              : "rail-in inset-x-0 bottom-0 h-[88dvh] rounded-t-3xl border-t border-line lg:inset-x-auto lg:top-[var(--rail-top)] lg:right-0 lg:h-[calc(100dvh-var(--rail-top))] lg:w-[440px] xl:w-[520px] lg:border-l"
        }`}
      >
        <header className={`border-b border-line px-4 ${minimised ? "py-2" : "py-3"}`}>
          {!minimised && (
            <span
              aria-hidden="true"
              className="mx-auto -mt-1 mb-2 block h-1 w-10 rounded-full bg-line lg:hidden"
            />
          )}
          <div className={`flex items-center gap-1 ${inner}`}>
            <div className="min-w-0 flex-1">
              <h2
                id="ask-title"
                className="flex items-center gap-2 font-serif text-xl leading-tight"
              >
                <Icon d={SPARK} />
                Ask {SHOPPER_NAME}
                <span className="sr-only">
                  , your Personal Shopper{minimised ? " (minimised)" : ""}
                </span>
                {!minimised && velune.grantRemaining !== undefined && (
                  <span className="velune-glass-pill pill shrink-0 border-line font-sans text-[11px] text-ok tabular-nums">
                    <span className="sr-only sm:not-sr-only">Connected ·&nbsp;</span>
                    {money(velune.grantRemaining)} left
                  </span>
                )}
              </h2>
              {minimised && (
                <p aria-live="polite" className="line-clamp-2 text-xs text-muted">
                  {status ?? preview(visible) ?? until}
                </p>
              )}
            </div>
            {minimised && (
              <button
                type="button"
                ref={restore}
                className="grid size-11 place-items-center rounded-full hover:bg-line/60"
                onClick={() => setAskState("open")}
                aria-controls="ask-panel"
                title="Open the conversation"
              >
                <Icon d={RESTORE} label="Open the conversation" />
              </button>
            )}
            {open && visible.length > 0 && !locked && (
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full hover:bg-line/60 disabled:opacity-40"
                onClick={() => setOverlay({ kind: "new" })}
                disabled={status !== undefined}
                title="New conversation"
              >
                <Icon d={NEW} label="New conversation" />
              </button>
            )}
            {open && (
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full hover:bg-line/60"
                onClick={() => setWide(!wide)}
                aria-pressed={wide}
                title={wide ? "Make it smaller" : "Make it bigger"}
              >
                <Icon d={wide ? COLLAPSE : EXPAND} label="Make it bigger" />
              </button>
            )}
            {open && (
              <button
                type="button"
                className="grid size-11 place-items-center rounded-full hover:bg-line/60"
                onClick={minimise}
                title="Minimise"
              >
                <Icon d={MINIMISE} label="Minimise your Personal Shopper" />
              </button>
            )}
            <button
              type="button"
              className="grid size-11 place-items-center rounded-full hover:bg-line/60"
              onClick={close}
              title="Close"
            >
              <Icon d={CLOSE} label="Close your Personal Shopper" />
            </button>
          </div>
        </header>

        {/* Hidden, never unmounted, while minimised: the widget keeps its frame and its state.
            As a phone's sheet, a short conversation sits on the composer, its latest message at
            the bottom like a messaging app's (owner's iPhone, 2026-11-30): the auto margin, unlike
            justify-end, leaves a long one scrollable from its first message. */}
        <div
          ref={list}
          onScroll={(event) => {
            const box = event.currentTarget;
            atEnd.current = stillAtEnd(box, atEnd.current, sized.current);
            sized.current = { scrollHeight: box.scrollHeight, clientHeight: box.clientHeight };
          }}
          className={
            minimised
              ? "hidden"
              : "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 max-lg:flex max-lg:flex-col"
          }
        >
          <div className={`space-y-4 max-lg:mt-auto ${inner}`}>
            {bagCount > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-3.5 py-2 text-sm">
                <span>
                  Your bag:{" "}
                  <span className="font-medium tabular-nums">
                    {bagCount} piece{bagCount === 1 ? "" : "s"}
                  </span>
                </span>
                <Link href="/cart" className="font-medium underline">
                  View bag
                </Link>
              </div>
            )}
            {visible.length === 0 && (
              <div className="space-y-3 pt-3">
                <p className="eyebrow">Your Personal Shopper</p>
                <p className="font-serif text-2xl leading-snug">
                  Find a piece, check a size, fill your bag.
                </p>
                <p className="text-sm text-muted">
                  It shops this store with you and hands you the checkout to pay; signed in, you may
                  let it pay with a saved card.
                </p>
                <div className="pt-1">{chips}</div>
                {/* The header no longer carries it (owner, 2026-12-03): said once, where a
                    conversation starts. */}
                <p className="text-xs text-muted">Answers can be wrong; check before you pay.</p>
              </div>
            )}
            <ol role="log" aria-live="polite" aria-label="Conversation" className="space-y-4">
              {visible.map((message, index) => (
                <Bubble
                  key={`${message.role}:${message.at}`}
                  message={message}
                  widget={
                    one?.home === index ? (
                      // One commerce card: the store's widget, then the express wallets of
                      // the bag in view, which asks for them by itself (owner, 2026-12-05: no
                      // button to press first). No delivery line: the wallet's own sheet asks
                      // it, and every other choice is the checkout page's (owner, 2026-12-03).
                      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
                        <WidgetFrame
                          uri={one.uri}
                          feed={one.feed}
                          onResult={onResult}
                          onOpen={(path) => void fromWidget(path)}
                          velune={velune}
                          onStepUp={askStepUp}
                          onResized={followTap}
                          onSeen={onSeen}
                        />
                        {express ? (
                          <section
                            aria-label="Express checkout"
                            className="space-y-3 p-3.5 text-center"
                          >
                            <h2 className="eyebrow">Express checkout</h2>
                            <ExpressPay
                              key={express}
                              checkoutId={express}
                              page="minicart"
                              priced={expressPriced.current}
                              onRepriced={() => void refreshCheckout(express)}
                              onPaying={(paying) => {
                                expressPaying.current = paying;
                                // The checkout's own page waits while this payment goes on.
                                holdInChat(express, paying);
                              }}
                              onPaid={() => {
                                const paid = express;
                                expressPaying.current = false;
                                setExpress(undefined);
                                void refreshCheckout(paid);
                              }}
                            />
                          </section>
                        ) : null}
                      </div>
                    ) : undefined
                  }
                />
              ))}
            </ol>
            {status && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted">
                <span className="inline-flex gap-1" aria-hidden="true">
                  <span className="size-1.5 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
                  <span className="size-1.5 animate-pulse rounded-full bg-muted [animation-delay:150ms] motion-reduce:animate-none" />
                  <span className="size-1.5 animate-pulse rounded-full bg-muted [animation-delay:300ms] motion-reduce:animate-none" />
                </span>
                {status}
              </p>
            )}
            <div ref={bottom} />
          </div>
        </div>

        <footer
          className={`px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${minimised ? "pt-2" : "border-t border-line pt-3"}`}
        >
          <div className={`space-y-2.5 ${inner}`}>
            {unavailable && (
              <p className="text-sm text-bad">Your Personal Shopper is not available right now.</p>
            )}
            {locked && <p className="text-sm text-bad">The store paused this conversation.</p>}
            {ended && !unavailable && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-muted">{endedText(view?.reason)}</p>
                <button
                  type="button"
                  className="btn-ghost min-h-10 px-4 py-1.5"
                  onClick={() => void startNew()}
                >
                  Start again
                </button>
              </div>
            )}
            {notice && !unavailable && (
              <p role="alert" className="text-sm text-bad">
                {notice}
              </p>
            )}
            <VoicePanel voice={voice} />
            <form onSubmit={submit} className="flex items-end gap-2">
              <label className="sr-only" htmlFor="ask-input">
                Message your Personal Shopper
              </label>
              <textarea
                id="ask-input"
                ref={input}
                rows={1}
                maxLength={MAX_CHARS}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeys}
                disabled={unavailable || locked || calling}
                placeholder={calling ? "On a voice call…" : "Ask about a piece…"}
                className="field max-h-40 min-h-11 min-w-0 flex-1 resize-none py-2.5 [field-sizing:content]"
              />
              <MuteButton voice={voice} />
              <VoiceButton voice={voice} />
              <button
                type="submit"
                className="btn size-11 shrink-0 px-0"
                disabled={!draft.trim() || status !== undefined || unavailable || locked || calling}
              >
                <Icon d={SEND} label="Send" />
              </button>
            </form>
            {draft.length > MAX_CHARS - 200 && (
              <p className="text-right text-xs text-muted tabular-nums">
                {draft.length} / {MAX_CHARS}
              </p>
            )}
          </div>
        </footer>
      </aside>
      {overlay?.kind === "card" && (
        <ChatCardSaveModal
          onClose={() => afterOverlay(overlay.checkoutId)}
          onSaved={() => afterOverlay(overlay.checkoutId)}
        />
      )}
      {overlay?.kind === "budget" && (
        <ChatBudgetModal
          mode={overlay.mode}
          grantId={view?.grant?.id}
          onClose={() => setOverlay(undefined)}
          onDone={() => afterOverlay(overlay.checkoutId)}
        />
      )}
      {overlay?.kind === "step-up" && (
        <ChatStepUpModal webauthn={Boolean(view?.webauthn)} onDone={stepUpEnded} />
      )}
      {overlay?.kind === "new" && (
        <ChatNewModal
          onClose={() => setOverlay(undefined)}
          onConfirm={() => {
            setOverlay(undefined);
            void startNew();
          }}
        />
      )}
    </>
  );
}
