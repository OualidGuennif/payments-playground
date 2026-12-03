"use client";
// Spec: knowledge/components/ask-agent.md
// The console's password sign-in. The Back Office shows the same form (owner, 2026-12-03): one
// password and one sign-in open both.
import { type FormEvent, useState } from "react";
import { consoleCall } from "./consoleApi";

export function ConsoleSignIn({
  onDone,
  title = "Atelier Velune console",
}: {
  onDone: () => void;
  title?: string;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const answer = await consoleCall("/login", { password });
    setBusy(false);
    setPassword("");
    if (answer.status === 200) onDone();
    else setError(answer.status === 429 ? "Too many tries. Wait 15 minutes." : answer.error);
  };
  return (
    <form onSubmit={submit} className="panel mx-auto max-w-sm space-y-4">
      <div className="space-y-1">
        <p className="eyebrow">Owner only</p>
        <h1 className="text-2xl">{title}</h1>
      </div>
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Console password</span>
        <input
          type="password"
          autoComplete="current-password"
          className="field min-h-11"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <button type="submit" className="btn w-full" disabled={busy || !password}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
