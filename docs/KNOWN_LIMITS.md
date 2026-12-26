# Known limits and simulations

What these playgrounds do not do, and where something is simulated rather than real. Read this
before concluding that an integration is proven.

## What "verified" means here

No payment path is described as working without live Adyen TEST credentials, enabled payment
methods, an allow-listed origin and an active webhook. Builds, local contracts, security checks and
mocks are all verifiable without ever taking a transaction, but they prove the code runs, not that
your Adyen account is configured.

## Agentic Commerce

The store speaks UCP 2026-08-25 (REST and MCP) behind PAP 1.0 sign-in. No language model runs in the
app: the agent is whatever MCP client the shopper points at it, and `scripts/pap-agent.ts` is a
scripted one for local runs. **No output is presented as a response from OpenAI, Google or Adyen.**

An agent pays with an ordinary Adyen Checkout TEST `/payments` call (`ContAuth`,
`UnscheduledCardOnFile`) on a card the signed-in account saved (handler `saved_card`). An agent
may also hand the checkout to the shopper, who pays in Drop-in at `continue_url`, or prepare
Adyen's hosted payment page through the conversational checkout (`prepare_payment`), which the
shopper opens. An agent brings no card data: the `network_token` handler is retired (a client
that still sends one gets `400 network_token_retired` and is not charged). The handler is not
Adyen's own agentic tokenizer or UCP payment handler, which needs an account role this repository
does not have; its id is the store's own, not an Adyen one.

The conversational checkout's limits: a wallet inside an assistant (ChatGPT's) is not offered and
was never tested, since the store calls no host payment API; the hosted page is Adyen Hosted
Checkout, not Pay by Link; a payment page holds its checkout for 25 minutes, and a payment Adyen
authorises on that page after the hold ended, when the shopper has since paid another way, may
leave a second authorised payment on the same checkout for the owner to refund by hand; a
shopper who creates an account from a remote assistant finds the checkout again through the
sign-up link's return, on the same browser only; the earlier UCP tools (`create_checkout`,
`update_checkout`) still record the buyer a client sends in the protocol trace, masked as
before, while the conversational steps record field names only. Adyen's hosted page names
itself "Pay by Link" in its browser title although the store makes it with `/sessions` and
`mode: hosted`, never `/paymentLinks`. A guest's draft is reached by its id alone (an
unguessable handle), and answers no contact whole and no street; an account's checkout needs
that account's proof. The billing address sent with a hosted session is the address the
order goes to (the shopper's, or the pickup point's), not one the shopper gave as their card's:
an address check on it means nothing. The payment link of an account's checkout offers to save
the card to that account and may show its saved cards, masked, to whoever opens the link.
Adyen accepts no redirect method on a hosted session: only the store's own form asks for `GET`.

Every UCP REST request must name a platform profile the store can fetch (`UCP-Agent:
profile="<https url>"`); a `curl` with a made-up URL now gets `profile_unreachable` (424). An MCP
call without `meta["ucp-agent"]` still runs, a deviation kept so generic MCP clients work. The store
fetches a profile without redirects, within 5 seconds and 256 KiB, and an https profile URL may not
name an IP literal. Before fetching any URL an agent gave it (a profile, a client document, a
`jwks_uri`), it resolves the host and refuses one that gives a private or link-local address, and a
loopback one unless the store itself runs on a loopback `PUBLIC_ORIGIN`, as a local run does. The
fetch resolves the name again, so a name whose answer changes in between (DNS rebinding) can still
be reached. It speaks UCP 2026-08-25 only and verifies no UCP message signature.

A client assertion may be signed with ES256, ES384, PS256, PS384, RS256 or EdDSA, so an MCP client
known by its client metadata document gets its token. A Poppy-Session's delegation still takes
only PAP's ES256 or PS384: a client whose published keys allow neither can call `/mcp` with its
bearer token alone, but a Session it sends is `invalid_session`.

A client assertion's `aud` may be the issuer, the issuer with a final slash, or the store's token
endpoint URL. PAP 1.0 §4.1 allows only the issuer; the owner chose on 2026-11-18 to accept the
token endpoint too, because ChatGPT's MCP connector was refused without it
([ADR-016](../knowledge/decisions/ADR-016-client-assertion-audience-for-mcp-clients.md)). An array
is still refused. A client tricked by another authorization server into signing an assertion for
this token endpoint can have it replayed here once, within its lifetime of at most 300 s.

Shoppers open their own accounts with a password and may add passkeys; passkeys have been tried only
with a software authenticator, not on a real device. Raising an agent's spend limit asks for the
password or a passkey every time, and so does adding a passkey; the session alone may lower a limit
or disconnect the agent. A limit is at most EUR 1000 when set from v0.5.3 on (one set higher before
stays until changed) and is not split per day or per order. An email address is never verified, and there
is no password reset and no account deletion. Approving an agent needs a signed-in account, and the
agent then acts for that account alone. Sign-in, sign-up, the account, consent, device approval and
the Back Office sit behind the playground's basic auth when it is set; the shop, cart, checkout and
order pages stay public, so a shopper handed a `continue_url` can pay without that pair. The Back
Office also asks the console's password (`CONSOLE_PASSWORD`), and is a 404 where none is set. Without the
basic auth, any client that reaches the store, an agent included, can open an account and approve
its own sign-in to it, an account with no saved card.

The payment lock (one payment at a time per checkout) is complete on the agent side, which pays
from the server. On the website, Drop-in's Sessions flow sends the payment from the browser to
Adyen, and the store's hold is asked in `beforeSubmit`: a modified browser that skips it can still
get a second authorisation. The store then places no second order (the checkout is already
completed), and the extra authorisation is cancelled by hand in the Customer Area.
A checkout's id is its link: whoever holds `continue_url` may pay it (a guest's contact reads
masked there; an express claim's delivery address is not in that view), and pressing Pay in the
payment form there holds the checkout, and its account's other payments, for up to 15 minutes, so
a holder of that link can also delay the account that way, or retire its open form by starting a
new one, three times each at most: a browser not signed in to that account then has to sign in to
pay it. A form that fails in the browser before Adyen
answers does not tell the store; its hold simply runs out. So does the hold of an Apple Pay or
Google Pay payment when Adyen's answer to the store's last step before it never came; when Adyen
refused that step, the store frees the checkout at once. A 3-D Secure challenge that outlasts
the hold lets an agent, or the form in another tab, pay meanwhile. The store learns of a browser's
payment only from Adyen's `AUTHORISATION` webhook and never asks for a session's result
(`GET /sessions/{id}`): the order appears a moment after the form says Adyen accepted the payment,
and never if no webhook reaches the server. A refusal webhook of an earlier card in the same form
ends the form's hold while a retry may still be authenticating. Adyen sends no webhook for a
payment it leaves pending: the form's hold covers it for 15 minutes, after which the checkout can
be paid again, and its webhook still settles it. An agent that completes again after a network
error with another bag or card, or after the shopper's form started a new attempt, sends a new
payment while the first one's outcome is still unknown; both count on the agent's limit. A payment
Adyen never answered stays counted there, and its checkout is kept, until its webhook or a retry
with the same bag and card tells. That retry needs a new `idempotency-key`: the store answers a key
it already answered with the same answer and sends nothing. If neither comes (a local run receives no
webhook), the amount stays counted until the shopper approves the agent's budget again. An answer that
asks for a shopper's step (a redirect, a 3-D Secure challenge) ends an agent's payment, since the store
shows that step to no one: its amount is given back, and counted again if a success webhook still comes.
When two payments are authorised, the second is cancelled by hand, as above. A signed-in shopper who opens the
payment form of a checkout no account holds becomes that checkout's account (with its own contact:
a guest's is dropped unless its email is the account's), and a checkout an agent created without a
token stays open to any agent that has its id, which reads its lines and status but not its buyer,
until an account takes it: another account's agent then no longer reaches it, and a caller with
no token only reads it (lines and status, no buyer): a change, a cancel or a payment asks it to
sign in.

Code Mode (`/mcp/code`) runs the agent's JavaScript in QuickJS on the server's main thread, not in
a separate process or worker. One run can hold the store for at most half a second of interpreter
time; an address gets 10 runs a minute and all runs together 10 seconds a minute. Many addresses
at once could still slow the store within that budget.

After a confirmed order (since v0.29.0), its lines leave the bag or
the agent's cart its checkout was made from, and nothing added since. Known limits of that rule:
a browser that forgot its checkout before that release cannot settle a bag it paid earlier, so
pieces left over from an older order are removed by hand; a guest's bag settles when one of the
store's pages, or the page's `begin_checkout` or `get_checkout_status`, next reads that
checkout, not before; the store's own chat (Lune) still empties the site's bag whole when the
bag it mirrors is paid in the chat; "confirmed" means authorised, not captured. The saved
places an account's checkout lists are the demo's four, the same for every account: the store
keeps no address book, and the checkout page shows the chosen demo place to anyone who holds
the checkout's link. The welcome offer's tote has no stock. The two-bag question has a tool on
the store's pages only: a remote MCP connection has no access to an account's bag.

Adyen cannot reach `localhost`, so a local run never receives the `AUTHORISATION` webhook: an
agent's saved-card order is still placed from the synchronous `/payments` answer, but a payment
made in a form, a wallet or Adyen's hosted page places no order locally until its webhook is
replayed. The Render Blueprint has put the SQLite
file on a 1 GB disk since v0.3.2, but the service used the disk only from 2026-11-18, once
`DATABASE_PATH` was set on it; before, each deploy emptied the store. It is not backed
up, and a local run without `DATABASE_PATH` writes `data/agentic.sqlite` under its working
directory.

## Payments

What a payment method can do varies by country, merchant contract, the method itself and how it is
configured. iDEAL, MB WAY and PayPal's settlement-only default are documented in
`packages/platform/payment-methods.ts`, but that file is this repo's model of Adyen's behaviour ,
not Adyen's answer. The Back Office does not replace the API response or the Customer Area.

A capture has been accepted on TEST and a CAPTURE notification settles the order, but a refund has
not been exercised yet, and cards are modelled as captured manually: on a merchant account that
captures automatically, capture is still offered. Without a webhook reaching the server, a card
order stops at "authorised". The dated, evidence-backed list is
[knowledge/current/digital-status.md](../knowledge/current/digital-status.md).

A saved card belongs to the visitor session that saved it: it is listed for 30 days at most,
counted from that session's first API call, and only in the browser holding its cookie. Clearing
cookies, another browser, or a restart without `SESSION_SIGNING_SECRET` ends the session, and the
card is listed for nobody. Its token stays in the Adyen TEST account: the playground does not delete
it. The Back Office still shows every order to every visitor
([ADR-026](../knowledge/decisions/ADR-026-shopper-reference-per-visitor-session.md)).

## Styling

The `styles` object reaches the secured fields, which render in Adyen-hosted iframes. **CSS cannot
cross into those iframes**, nothing in your stylesheet will change the card number field.

Design tokens (`--adyen-sdk-*`) are the supported way to theme everything else. The class-name rules
the panel also offers target Adyen's internal selectors, which are private API and can be renamed in
any release. A checkout styled that way can break on an upgrade; the panel marks it in red for that
reason.

Exports should be reviewed after every Adyen Web version bump. The token audit test enforces the
part that can be automated, it fails if the panel's catalogue and the shipped `adyen.css` disagree.

## Persistence and operations

SQLite fits development and a single-instance deployment with a persistent disk. Scaling out needs
PostgreSQL, distributed locking, a webhook queue and a shared rate limiter, none of which are here.

Backups and retention are not automated. See [SECURITY.md](SECURITY.md) for the rest of what is left
to your host.

The visitor counts of each `/console` keep at most 50,000 visitors a day, so a flood cannot grow the
file without end. A sender holding many IPv6 networks can fill that room, and the rest of that day is
then not counted; the console does not mark such a day. One visitor adds at most 1,000 pageviews and
300 tests to a day, and a test is counted when the payment call is made, whatever Adyen answers
([ADR-036](../knowledge/decisions/ADR-036-privacy-first-analytics-and-console.md)).

## Container user

The images start as root only inside `tools/docker/entrypoint.sh`: it chowns the Render disk
(`/var/data`) and `/app/data` to the image's `app` user (uid 1993), then `setpriv` drops to that
user before the app starts. A plain `USER app` is not enough: on 2026-10-31 the Render disk was
`root:1000 2775` and its SQLite files were `root:1000 644`, so uid 1993 cannot open the WAL. The
SAST missing-user rules are waived inline in the Dockerfiles because the runtime process is not
root; revisit if Render changes disk ownership or the entrypoint is removed.
