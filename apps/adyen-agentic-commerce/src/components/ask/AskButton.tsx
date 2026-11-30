"use client";
// Spec: knowledge/components/agentic-storefront.md
// Opens the Personal Shopper and sends its question at once (owner, 2026-11-30).
import type { ReactNode } from "react";
import { askAbout } from "./askClient";

export function AskButton({
  question,
  children,
  className = "btn-ghost",
}: {
  question: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button type="button" className={className} onClick={() => askAbout(question)}>
      {children}
    </button>
  );
}
