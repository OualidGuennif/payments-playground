// Spec: knowledge/components/agentic-storefront.md
// The browser's half of the store's cookieless counts (ADR-036): a view per page and the seconds a
// page was visible. From PING_MS to the send, a copy of packages/ui/activity.ts, held equal by
// packages/ui/activity.test.ts; the send differs, as the store has no CSRF cookie.

/** How often a visible page reports the time it was seen. */
export const PING_MS = 60_000;

/** The console never counts itself. */
export function countedPath(path: string): boolean {
  return path !== "/console" && !path.startsWith("/console/");
}

/**
 * Visible time, in whole seconds, between reports. A remainder under a second waits for the next
 * report, so time is neither lost nor counted twice. `now` is a millisecond clock.
 */
export class VisibleClock {
  private since: number | undefined;
  private seen = 0;

  constructor(
    private readonly now: () => number,
    visible: boolean,
  ) {
    this.since = visible ? now() : undefined;
  }

  shown(): void {
    this.since ??= this.now();
  }

  hidden(): void {
    this.bank();
    this.since = undefined;
  }

  /** The whole seconds seen since the last take, which are then forgotten. */
  take(): number {
    this.bank();
    const seconds = Math.floor(this.seen / 1000);
    this.seen -= seconds * 1000;
    return seconds;
  }

  private bank(): void {
    if (this.since === undefined) return;
    const now = this.now();
    this.seen += now - this.since;
    this.since = now;
  }
}

let lastView = { path: "", at: 0 };

/** One count to the store. keepalive lets the last one leave with a closing page; a lost count is
 *  no error the shopper needs to see. */
export function sendActivity(kind: "view" | "ping", path: string, activeSec = 0): void {
  if (!countedPath(path)) return;
  if (kind === "view") {
    // React's development double effect would count a page twice.
    const at = Date.now();
    if (lastView.path === path && at - lastView.at < 2000) return;
    lastView = { path, at };
  }
  fetch("/api/activity", {
    method: "POST",
    keepalive: true,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(kind === "view" ? { kind, path } : { kind, path, activeSec }),
  }).catch(() => undefined);
}
