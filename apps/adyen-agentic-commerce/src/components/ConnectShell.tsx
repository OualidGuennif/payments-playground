// Spec: knowledge/components/agentic-storefront.md
import type { ReactNode } from "react";

// The connect step is shown inside an assistant's own sheet or popup, so it is one card under the
// store's name and nothing else: `data-connect` makes globals.css drop the header, bar and footer.
// The name is not a link: nothing here leads out of a sign-in. The terms and the privacy notice
// went with the footer, so they stay one tap away, in a new tab that keeps the step open.
export function ConnectShell({ children }: { children: ReactNode }) {
  return (
    <div data-connect className="connect-shell space-y-4">
      <p className="text-center font-serif text-base uppercase tracking-[0.22em]">Atelier Velune</p>
      {children}
      <p className="flex justify-center gap-2 text-xs text-muted">
        <a
          href="/legal#terms"
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center px-2 underline"
        >
          Terms
        </a>
        <a
          href="/legal#privacy"
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center px-2 underline"
        >
          Privacy
        </a>
      </p>
    </div>
  );
}
