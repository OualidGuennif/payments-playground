---
type: Decision
title: "ADR-024: A stored profile opens only with its browser's key"
description: "Settings profiles are sealed under a key from PROFILE_ENCRYPTION_KEY and a key only the saving browser holds; only that browser sees or uses them, the HMAC key is required, and their webhooks wait for that browser."
tags: [decision, security, profiles, webhooks, encryption]
status: stable
generated:
  by: claude-code/opus-5.5
  at: 2026-12-08T01:15:00Z
sources:
  - id: profiles
    resource: ../../packages/platform/profiles.ts
    title: "ProfileStore: HKDF of the two keys, AES-256-GCM, listFor, the required fields"
  - id: cookies
    resource: ../../packages/platform/security.ts
    title: "readProfileKeys, writeProfileKey, forgetProfileKey and the per-browser cap"
  - id: routes
    resource: ../../packages/platform/base-api.ts
    title: "The shared profile routes and selectedSecrets, read with the request's keys"
  - id: webhooks
    resource: ../../apps/adyen-digital/src/server/webhook-items.ts
    title: "applyWebhookItem, storedProfileOf and settleAwaitingWebhooks"
  - id: secure-webhooks
    resource: https://docs.adyen.com/development-resources/webhooks/secure-webhooks
    title: "Adyen: secure webhooks, OAuth 2.0 recommended alongside HMAC"
---

# ADR-024: A stored profile opens only with its browser's key

**Context.** The playground is public so merchants and colleagues can try their own TEST
credentials. Until 2026-11-28 a profile added in Settings was sealed under
`PROFILE_ENCRYPTION_KEY` alone: anyone who could read the server's environment and its disk could
open every profile, and any visitor could list, use or delete any profile through `X-Profile-Id`.
The owner asked (2026-11-28) that the default profile stay the one every browser uses, that a
merchant could still switch to their own credentials under an alias only they recognise, that the
HMAC key be required, that even someone inside the server could not open or find the API, client
and HMAC keys, and that the page recommend OAuth for webhooks in production.

**Decision.**

- A profile is sealed with AES-256-GCM under `HKDF-SHA256(ikm = browser key, salt =
  PROFILE_ENCRYPTION_KEY, info = "profile:<app>:<id>")`. The browser key is 32 random bytes the
  server generates when the profile is saved, hands to the browser in an HttpOnly, SameSite=Strict
  cookie `adyen_key_<app>_<id>` (Secure over HTTPS, 400 days) and never stores. The database and
  the environment, even together, do not open a profile; the browser key with another server key
  does not either.
- For a browser without that cookie the profile does not exist: it is not listed, `X-Profile-Id`
  naming it falls back to the default profile, choosing it or deleting it answers 404. A delete
  whose id is not a UUID answers 404 before any work, and only a delete that removed a profile
  writes an audit row (2026-12-08, security scan). A browser holds ten profiles at most. The label is an alias the merchant picks; the form asks for a
  pseudonym, because the label is stored in clear.
- A profile needs a merchant account, an API key, a TEST client key and a hexadecimal webhook HMAC
  key; nothing else from the request body is sealed.
- `POST /webhook` verifies with the default profile's HMAC key. An item for an order made under a
  stored profile that fails it is kept, unapplied, in `webhooks_awaiting_key` (200 per profile at
  most) and the delivery answers 202. A later `/api/digital/*` request carrying that profile's
  browser key opens its HMAC key, verifies each waiting item, records it with its verdict and
  applies only the valid ones, before the request is handled. Order state still comes from
  HMAC-valid webhooks only ([ADR-007](ADR-007-order-state-from-authoritative-events.md)).
- Profiles sealed under the server key alone are dropped at start (`DROP TABLE profiles`): they
  opened for anyone inside the server.
- Settings recommends OAuth 2.0 on the webhook endpoint in production, as Adyen does, on top of
  HMAC. The playground itself does not take OAuth webhooks.

**Not chosen.** ML-KEM (FIPS 203) for storage: it is a key agreement for two parties talking, not a
way to store data, and the server must still hold the plaintext keys to call Adyen. AES-256 keeps
a 128-bit margin against Grover's algorithm. Post-quantum protection belongs to the connection,
where Cloudflare already negotiates X25519MLKEM768 with browsers that support it (measured
2026-11-27). Not chosen either: a KMS, accounts, Basic Auth, or a passphrase per profile.

**Consequences.** A cleared cookie, another browser or another device loses the profile for good;
the merchant adds it again. The browser key reaches the server inside that browser's requests, so
someone running code on the live server while the merchant uses the playground could read the
keys in use; what is stored stays sealed. A stored profile's webhooks change nothing until its
browser asks for the order, its list or its webhooks again, which `/result` and the Back Office do
by polling. The Back Office still lists every order, whoever made it. Anyone can name such an
order in forged webhooks: they fill the profile's 200 waiting slots, and until its browser settles
them its genuine webhooks are refused (401, Adyen retries); like the 70 orders kept, accepted
without accounts. An order whose profile is gone (deleted, or removed at this upgrade) keeps its
last state, since its webhooks no longer verify; adding the profile again gives a new id.
