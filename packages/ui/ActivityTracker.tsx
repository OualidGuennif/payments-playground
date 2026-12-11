"use client";
// Spec: knowledge/components/ui-package.md
import { useEffect } from "react";
import { countedPath, PING_MS, sendActivity, VisibleClock } from "./activity.ts";

/** Counts the page at `path` (ADR-036). It renders nothing and sets no cookie. */
export function ActivityTracker({ path }: { path: string }) {
  useEffect(() => {
    if (!countedPath(path)) return;
    sendActivity("view", path);
    const clock = new VisibleClock(() => performance.now(), document.visibilityState === "visible");
    const report = () => {
      const seconds = clock.take();
      if (seconds > 0) sendActivity("ping", path, seconds);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") return clock.shown();
      clock.hidden();
      report();
    };
    const timer = window.setInterval(report, PING_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", report);
    return () => {
      report();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", report);
    };
  }, [path]);
  return null;
}
