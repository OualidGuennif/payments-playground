// Spec: knowledge/components/ask-agent.md
// The panel's line icons: decorative unless a label makes them the control's name.
// The Shopper's own name, from the house's, and its mark: every door to it shows the two
// together (owner, 2026-12-03). Its prompts say the same name (server/ask/agent.ts, voice.ts).
export const SHOPPER_NAME = "Lune";
export const SPARK =
  "M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z";

export const Icon = ({ d, label }: { d: string; label?: string }) => (
  <svg
    viewBox="0 0 24 24"
    className="size-5"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden={label ? undefined : true}
    role={label ? "img" : undefined}
    aria-label={label}
  >
    <path d={d} />
  </svg>
);
