"use client";
// Spec: knowledge/components/adyen-agentic-commerce.md
// The Back Office signed out: the console's password form, then the page asked again, so the
// server draws it with the sign-in it now reads.
import { ConsoleSignIn } from "@/components/console/ConsoleSignIn";

export function BackOfficeSignIn() {
  return (
    <ConsoleSignIn title="Atelier Velune Back Office" onDone={() => window.location.reload()} />
  );
}
