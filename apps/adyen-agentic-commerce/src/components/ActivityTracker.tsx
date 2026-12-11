"use client";
// Spec: knowledge/components/agentic-storefront.md
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { countedPath, PING_MS, sendActivity, VisibleClock } from "@/lib/activity";

/** Counts the page being read (ADR-036), once the root layout mounts it; it follows each route
 *  change, renders nothing and sets no cookie. */
export function ActivityTracker() {
  const path = usePathname() ?? "/";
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
