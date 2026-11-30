// Spec: knowledge/components/agentic-storefront.md
"use client";
// The one overlay the store's modals share, on a page or above the Personal Shopper (ADR-021): a
// centred card from 640 px; below, a sheet that rises from the bottom of the visual viewport, which
// it follows, so it sits above the iOS keyboard and never under the address bar (owner,
// 2026-11-30: the card held to the top read as stuck there). Focus stays inside, goes
// back where it was on close, and lands on a field by itself only with a fine pointer: on a phone
// that would open the keyboard before the shopper has read the card.
import { type ReactNode, type RefObject, useEffect, useId, useRef } from "react";

// iOS keeps the layout viewport when its keyboard opens and moves the visual one: a box that must
// stay in view (this overlay, the Personal Shopper's sheet) reads the visual viewport's top and
// height as `--vv-top` and `--vv-height`. Set through the CSSOM, never a style attribute. `onChange`
// runs after each change, once the box has its new size.
export function useVisualViewport(
  box: RefObject<HTMLElement | null>,
  active = true,
  onChange?: () => void,
) {
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    const target = box.current;
    const viewport = window.visualViewport;
    if (!active || !target || !viewport) return;
    const follow = () => {
      target.style.setProperty("--vv-top", `${Math.max(0, viewport.offsetTop)}px`);
      target.style.setProperty("--vv-height", `${viewport.height}px`);
      requestAnimationFrame(() => changed.current?.());
    };
    follow();
    viewport.addEventListener("resize", follow);
    viewport.addEventListener("scroll", follow);
    return () => {
      viewport.removeEventListener("resize", follow);
      viewport.removeEventListener("scroll", follow);
    };
  }, [box, active]);
}

const FOCUSABLE =
  "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]):not([hidden]), select:not([disabled]), textarea:not([disabled]), iframe";

const finePointer = () => window.matchMedia("(pointer: fine)").matches;

function focusStart(box: HTMLElement) {
  const field = finePointer() ? box.querySelector<HTMLElement>("[data-autofocus]") : null;
  (field ?? box).focus({ preventScroll: true });
}

export function ChatOverlayModal({
  title,
  onClose,
  busy = false,
  focusKey,
  header,
  children,
}: {
  title: ReactNode;
  // Stays in view with the title while the body scrolls (the checkout sheet's steps).
  header?: ReactNode;
  onClose: () => void;
  // While busy, Escape, the backdrop and the close button wait for the answer.
  busy?: boolean;
  // A new value (a new step) starts focus again on its first field.
  focusKey?: unknown;
  children: ReactNode;
}) {
  const titleId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  // The page behind stays still; focus goes back where it was on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    document.documentElement.classList.add("overflow-hidden");
    return () => {
      document.documentElement.classList.remove("overflow-hidden");
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  useVisualViewport(frame);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each step draws new fields to focus
  useEffect(() => {
    if (dialog.current) focusStart(dialog.current);
  }, [focusKey]);

  // After a refusal (a wrong password, a cancelled passkey) focus comes back inside the card.
  useEffect(() => {
    const box = dialog.current;
    if (busy || !box || box.contains(document.activeElement)) return;
    focusStart(box);
  }, [busy]);

  // Keys are read on the document: a button disabled while busy drops focus to the page, and
  // Escape and Tab must still close the card or come back inside it.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const box = dialog.current;
      if (!box) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items.at(-1);
      const at = document.activeElement;
      const inside = at instanceof Node && box.contains(at) && at !== box;
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      if (!inside || (event.shiftKey && at === first) || (!event.shiftKey && at === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close"
        className="velune-scrim fixed inset-0 z-[60] cursor-default"
        onClick={() => !busy && onClose()}
      />
      <div
        ref={frame}
        className="pointer-events-none fixed inset-x-0 top-[var(--vv-top,0px)] z-[60] flex h-[var(--vv-height,100dvh)] items-end justify-center px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:items-center sm:p-6"
      >
        <div
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="velune-glass-card velune-sheet pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-3xl border border-line text-ink shadow-xl outline-none sm:max-w-md"
        >
          {/* The title and the close button never scroll away (owner, 2026-11-30). */}
          <div className="shrink-0 space-y-3 px-5 pt-5 pb-2 sm:px-7 sm:pt-7">
            <div className="flex items-start justify-between gap-4">
              <h2 id={titleId} className="min-w-0 text-2xl">
                {title}
              </h2>
              <button
                type="button"
                aria-label="Close"
                className="btn-ghost size-11 min-h-11 shrink-0 p-0"
                disabled={busy}
                onClick={onClose}
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
            {header}
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pt-2 pb-5 sm:px-7 sm:pb-7">
            {children}
          </div>
        </div>
      </div>
    </>
  );
}
