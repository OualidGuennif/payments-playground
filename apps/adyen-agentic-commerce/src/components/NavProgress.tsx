"use client";
// Spec: knowledge/components/agentic-storefront.md
// A thin bar under the header while a link's page is on its way, so a page that takes more than a
// moment to come does not look like a tap that did nothing. Quick pages never show it.
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const SHOW_AFTER_MS = 150;
// A navigation that never lands (a download, a cancelled load) must not leave the bar running.
const GIVE_UP_MS = 8000;

export function NavProgress() {
  const pathname = usePathname();
  const [on, setOn] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // The new page's path is the signal that it arrived.
  useEffect(() => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
    setOn(false);
  }, [pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download"))
        return;
      const to = new URL(link.href, window.location.href);
      // Another site, the same page (a filter, an anchor) or a raw file: no page is on its way.
      if (to.origin !== window.location.origin || to.pathname === window.location.pathname) return;
      if (to.pathname.startsWith("/api/")) return;
      for (const t of timers.current) clearTimeout(t);
      timers.current = [
        setTimeout(() => setOn(true), SHOW_AFTER_MS),
        setTimeout(() => setOn(false), GIVE_UP_MS),
      ];
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      for (const t of timers.current) clearTimeout(t);
    };
  }, []);

  return <div aria-hidden="true" className="nav-progress" data-on={on || undefined} />;
}
