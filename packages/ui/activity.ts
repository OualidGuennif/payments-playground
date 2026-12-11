// Spec: knowledge/components/ui-package.md
// The browser's half of the cookieless counts (ADR-036): a view per page, and the seconds a page was
// visible, sent at most once a minute and when it is hidden or left. Nothing here is stored.
import { readCookie } from "./client.ts";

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

/** One count to the app's own server. keepalive lets the last one leave with a closing page; a lost
 *  count is no error the visitor needs to see. */
export function sendActivity(kind: "view" | "ping", path: string, activeSec = 0): void {
  const token = readCookie("adyen_csrf");
  if (!token || !countedPath(path)) return;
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
    headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
    body: JSON.stringify(kind === "view" ? { kind, path } : { kind, path, activeSec }),
  }).catch(() => undefined);
}
