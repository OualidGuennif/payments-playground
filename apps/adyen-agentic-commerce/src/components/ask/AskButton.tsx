"use client";
// Spec: knowledge/components/agentic-storefront.md
// Opens the Personal Shopper and sends its question at once (owner, 2026-11-30).
import type { ReactNode } from "react";
import { askAbout } from "./askClient";
import { Icon, SHOPPER_NAME, SPARK } from "./AskIcon";

export function AskButton({
  question,
  children,
  className = "btn-ghost",
}: {
  question: string;
  // Without a label of its own the button names the Shopper: its mark, then "Ask Lune".
  children?: ReactNode;
  className?: string;
}) {
  return (
    <button type="button" className={className} onClick={() => askAbout(question)}>
      {children ?? (
        <>
          <Icon d={SPARK} />
          Ask {SHOPPER_NAME}
        </>
      )}
    </button>
  );
}
