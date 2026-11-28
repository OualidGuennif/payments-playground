"use client";
import { apiClient, unwrap } from "@suite/ui/client.ts";
import { Field } from "@suite/ui/components.tsx";
import { useCopy } from "@suite/ui/useCopy.ts";
import { type FormEvent, useEffect, useState } from "react";
import type { App } from "@/server/api";

// Built per call: the client reads window, which a server render does not have.
const api = () => apiClient<App>();

interface Profile {
  id: string;
  label: string;
  isDefault: boolean;
  isConfigured: boolean;
  missingFields: string[];
  merchantAccount?: string;
  updatedAt: string;
}

interface Bootstrap {
  profile: Profile;
  profiles: Profile[];
  clientKey: string | null;
  webhookUrl: string;
  webhookHmacConfigured: boolean;
}

export default function ProfileManager() {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [merchantAccount, setMerchantAccount] = useState("");
  const [clientKey, setClientKey] = useState("");
  const [hmacKey, setHmacKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { copied, copy } = useCopy();

  async function load() {
    setBootstrap(unwrap(await api().api.bootstrap.get()));
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: loads once on mount; load reads nothing from render scope.
  useEffect(() => {
    load().catch((cause) => setError(cause instanceof Error ? cause.message : "Load failed."));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      unwrap(
        await api().api.profiles.post({
          label,
          secrets: { apiKey, merchantAccount, clientKey, hmacKey },
        }),
      );
      setLabel("");
      setApiKey("");
      setMerchantAccount("");
      setClientKey("");
      setHmacKey("");
      setMessage("Sealed on the server. Only this browser can open it, and it is now in use.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function select(id: string) {
    unwrap(await api().api.profiles.preferred.post({ profileId: id }));
    await load();
  }

  async function remove(id: string, name: string) {
    if (!globalThis.confirm(`Delete the profile "${name}"? This cannot be undone.`)) return;
    unwrap(await api().api.profiles({ id }).delete());
    await load();
  }

  const active = bootstrap?.profile;

  return (
    <div className="settings">
      {error ? (
        <div className="notice notice--danger" role="alert">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="notice" role="status">
          {message}
        </div>
      ) : null}

      <section className="settings-card">
        <header className="settings-card__head">
          <h2>Connection</h2>
          {active ? (
            <span
              className={`status-pill status-pill--${active.isConfigured ? "positive" : "warning"}`}
            >
              {active.isConfigured ? "Ready" : "Incomplete"}
            </span>
          ) : null}
        </header>
        {active ? (
          <dl className="facts settings-facts">
            <dt>Profile in use</dt>
            <dd>{active.label}</dd>
            <dt>Merchant account</dt>
            <dd>{active.merchantAccount ?? "Not set"}</dd>
            <dt>Client key</dt>
            <dd>{bootstrap?.clientKey ? "Set (test_…)" : "Missing"}</dd>
            {!active.isConfigured ? (
              <>
                <dt>Missing</dt>
                <dd>{active.missingFields.join(", ")}</dd>
              </>
            ) : null}
            <dt>Webhook HMAC key</dt>
            <dd>{bootstrap?.webhookHmacConfigured ? "Set" : "Missing: webhooks are rejected"}</dd>
            <dt>Webhook URL</dt>
            <dd>
              <button
                type="button"
                className="text-button mono"
                onClick={() => copy(bootstrap?.webhookUrl ?? "", { raw: true })}
              >
                {copied === bootstrap?.webhookUrl ? "Copied" : bootstrap?.webhookUrl}
              </button>
            </dd>
          </dl>
        ) : (
          <p className="muted">Loading…</p>
        )}
        <p className="settings-note">
          Point a TEST standard webhook at this URL and put its HMAC key in the profile: every
          webhook is checked with it. A profile you added checks its webhooks when this browser next
          opens the order. API and HMAC keys are never sent to the browser.
        </p>
        <div className="notice" role="note">
          <div>
            <strong>In production, turn on OAuth for your webhooks</strong>
            <p>
              Adyen recommends OAuth 2.0 on the webhook endpoint, on top of the HMAC signature.{" "}
              <a
                href="https://docs.adyen.com/development-resources/webhooks/secure-webhooks"
                target="_blank"
                rel="noreferrer"
              >
                Secure webhooks
              </a>
            </p>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <header className="settings-card__head">
          <h2>Profiles</h2>
        </header>
        <ul className="profile-list">
          {bootstrap?.profiles.map((profile) => (
            <li className="profile-item" key={profile.id}>
              <span className="profile-item__main">
                <strong>{profile.label}</strong>
                <small>
                  {profile.isDefault
                    ? `The playground's own TEST account · ${
                        profile.isConfigured
                          ? "Ready"
                          : `Missing ${profile.missingFields.join(", ")}`
                      }`
                    : "Yours · only this browser can open it"}
                </small>
              </span>
              <span className="profile-item__actions">
                {bootstrap.profile.id === profile.id ? (
                  <span className="status-pill status-pill--positive">In use</span>
                ) : (
                  <button
                    className="button button--secondary button--small"
                    type="button"
                    onClick={() => select(profile.id)}
                  >
                    Use
                  </button>
                )}
                {!profile.isDefault ? (
                  <button
                    className="button button--danger button--small"
                    type="button"
                    onClick={() => remove(profile.id, profile.label)}
                  >
                    Delete
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>

        <details className="settings-add">
          <summary>Add your own TEST credentials</summary>
          <form className="settings-form" onSubmit={save}>
            <div className="notice" role="note">
              <div>
                <strong>How your credentials are stored</strong>
                <p>
                  Sealed with AES-256-GCM under a key made from two halves: one kept by the server,
                  one kept only by this browser in a cookie no script can read. The database and the
                  server's settings, even together, cannot open them. Nobody else sees or uses this
                  profile; clear this browser's cookies and it is gone for good, so add it again.
                  Your connection to the playground uses post-quantum key agreement (X25519MLKEM768)
                  when your browser supports it.
                </p>
              </div>
            </div>
            <Field
              label="Alias"
              htmlFor="profile-label"
              hint='A pseudonym only you recognise, like "i-love-crumbles". Not your company name.'
            >
              <input
                id="profile-label"
                required
                minLength={2}
                maxLength={80}
                autoComplete="off"
                value={label}
                onChange={(event) => setLabel(event.currentTarget.value)}
              />
            </Field>
            <Field
              label="Merchant account"
              htmlFor="merchant-account"
              hint="Customer Area, the account name at the top left"
            >
              <input
                id="merchant-account"
                required
                autoComplete="off"
                value={merchantAccount}
                onChange={(event) => setMerchantAccount(event.currentTarget.value)}
              />
            </Field>
            <Field
              label="API key"
              htmlFor="api-key"
              hint="Customer Area, Developers, API credentials"
            >
              <input
                id="api-key"
                type="password"
                required
                autoComplete="new-password"
                value={apiKey}
                onChange={(event) => setApiKey(event.currentTarget.value)}
              />
            </Field>
            <Field
              label="Client key"
              htmlFor="client-key"
              hint="Same API credential, Client settings; starts with test_"
            >
              <input
                id="client-key"
                type="password"
                required
                autoComplete="new-password"
                value={clientKey}
                onChange={(event) => setClientKey(event.currentTarget.value)}
              />
            </Field>
            <Field
              label="Webhook HMAC key"
              htmlFor="hmac-key"
              hint="Developers, Webhooks, your standard webhook; every webhook is checked with it"
            >
              <input
                id="hmac-key"
                type="password"
                required
                autoComplete="new-password"
                value={hmacKey}
                onChange={(event) => setHmacKey(event.currentTarget.value)}
              />
            </Field>
            <button
              className="button button--primary button--block"
              type="submit"
              disabled={saving}
            >
              {saving ? "Sealing…" : "Save profile"}
            </button>
            <p className="settings-note">
              TEST values only: LIVE client keys and LIVE endpoints are rejected.
            </p>
          </form>
        </details>
      </section>
    </div>
  );
}
