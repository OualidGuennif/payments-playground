"use client";
// Spec: knowledge/components/ui-package.md
// The /console page of digital and styling (ADR-036): the sign-in, then the app's tabs. Signed
// out is what the server says, never a guess; every change carries X-Console and the CSRF token.
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { readCookie } from "./client.ts";
import { ConsoleAnalytics, type LoadReport } from "./ConsoleAnalytics.tsx";

export type ConsoleAnswer<T> = { data?: T; error?: string; status: number };

/** A call to /api/console/*. Answers are never cached; a refusal comes back as `error`. */
export async function consoleCall<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<ConsoleAnswer<T>> {
  const method = init.method ?? (init.body === undefined ? "GET" : "POST");
  const headers = new Headers({ Accept: "application/json", "X-Console": "1" });
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const token = readCookie("adyen_csrf");
  if (token && method !== "GET") headers.set("X-CSRF-Token", token);
  try {
    const response = await fetch(`/api/console${path}`, {
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) return { data: payload as T, status: response.status };
    const retry = response.headers.get("retry-after");
    const error =
      response.status === 429 && retry
        ? `Too many tries. Try again in ${Math.ceil(Number(retry) / 60)} min.`
        : typeof payload.error === "string"
          ? payload.error
          : `The console answered ${response.status}.`;
    return { error, status: response.status };
  } catch {
    return { error: "No answer from the server.", status: 0 };
  }
}

export const loadAnalytics: LoadReport = (rangeDays) =>
  consoleCall(`/analytics?range=${rangeDays}`);

function SignIn({ onDone, appName }: { onDone: () => void; appName: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const answer = await consoleCall<{ signedIn: boolean }>("/login", { body: { password } });
    setBusy(false);
    setPassword("");
    if (answer.data?.signedIn) onDone();
    else setError(answer.error ?? "The console could not sign you in.");
  };
  return (
    <form className="console-signin" onSubmit={submit}>
      <h1>{appName} console</h1>
      <p className="console-muted">
        For the playground's owner. Five wrong tries lock it for 15 min.
      </p>
      <label htmlFor="console-password">Password</label>
      <input
        id="console-password"
        type="password"
        autoComplete="current-password"
        required
        minLength={16}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        aria-describedby={error ? "console-signin-error" : undefined}
      />
      {error && (
        <p id="console-signin-error" className="console-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="console-button console-button--primary" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export type ConsoleTab = { id: string; label: string; render: () => ReactNode };

export function ConsoleShell(props: { appName: string; tabs: ConsoleTab[] }) {
  // undefined: not known yet; the status call says which.
  const [signedIn, setSignedIn] = useState<boolean>();
  const [tab, setTab] = useState(props.tabs[0]?.id);
  useEffect(() => {
    void consoleCall<{ signedIn: boolean }>("/status").then((answer) =>
      setSignedIn(answer.data?.signedIn === true),
    );
  }, []);
  if (signedIn === undefined) return <p className="console-muted">Loading…</p>;
  if (!signedIn) return <SignIn appName={props.appName} onDone={() => setSignedIn(true)} />;
  const signOut = async () => {
    await consoleCall("/logout", { body: {} });
    setSignedIn(false);
  };
  const current = props.tabs.find((item) => item.id === tab) ?? props.tabs[0];
  return (
    <div className="console">
      <div className="console-top">
        <h1>{props.appName} console</h1>
        <button type="button" className="console-button" onClick={signOut}>
          Sign out
        </button>
      </div>
      {props.tabs.length > 1 && (
        <nav className="console-tabs" aria-label="Console">
          {props.tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={item.id === current?.id ? "page" : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      )}
      {current?.render()}
    </div>
  );
}

/** A console with the Analytics view alone, as the styling playground has it. */
export function AnalyticsConsole(props: { appName: string; app: string }) {
  return (
    <ConsoleShell
      appName={props.appName}
      tabs={[
        {
          id: "analytics",
          label: "Analytics",
          render: () => <ConsoleAnalytics load={loadAnalytics} app={props.app} />,
        },
      ]}
    />
  );
}
