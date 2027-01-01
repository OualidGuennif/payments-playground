// Spec: knowledge/components/adyen-agentic-commerce.md
// Customer accounts (ADR-015): email and password, passkeys, and the session cookie that carries
// them. Only hashes are stored: a session is found by the SHA-256 of its cookie, a password by
// its argon2id hash, and a passkey keeps its public key alone.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { config } from "../core/config";
import { count, findBy, get, put, remove, removeExpired } from "../core/db";
import { clientKey, isRecord, newId, secret, sha256 } from "../core/util";

export type Customer = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  // WebAuthn's user handle: random, so an authenticator never stores the email.
  webauthnUserId: string;
  createdAt: string;
};

export type Passkey = {
  id: string;
  customerId: string;
  publicKey: string;
  counter: number;
  transports?: string[];
  createdAt: string;
  lastUsedAt?: string;
};

// createdAt and confirmedAt (unix seconds) date the sign-in and the last proof: a password, or a
// passkey whose device verified the user. Without a confirmedAt there was none yet (ADR-021).
type CustomerSession = {
  id: string;
  customerId: string;
  expiresAt: number;
  createdAt?: number;
  confirmedAt?: number;
};

type Challenge = {
  id: string;
  challenge: string;
  purpose: "register" | "login" | "confirm";
  customerId?: string;
  // Who asked: the account for a registration or a confirmation, else the SHA-256 of the
  // requester's client key (an address, or an IPv6 /64). None on challenges stored before it.
  owner?: string;
  // When it was made, in microseconds and never twice the same in a process, so an owner's oldest
  // is the one that gives way even when several share a second.
  issued?: number;
  expiresAt: number;
};

export class CustomerError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

const SESSION_TTL = 7 * 24 * 3600;
export const SESSIONS_PER_CUSTOMER = 20;
const CHALLENGE_TTL = 300;
// Anyone may ask for sign-in options, so the stored challenges are capped, and each requester keeps
// at most twenty live ones, its oldest giving way: filling the store takes 500 clients, where ten
// did before (F44). Twenty is the per-minute rate of sign-in starts an address already has.
export const CHALLENGES_MAX = 10_000;
export const CHALLENGES_PER_OWNER = 20;
const PASSKEYS_MAX = 10;
const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;
const nowSec = () => Math.floor(Date.now() / 1000);
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/;

// A loopback http origin cannot keep a __Host- cookie (it needs Secure), so local runs drop both.
const secureOrigin = () => config().publicOrigin.startsWith("https://");
export const sessionCookieName = () =>
  secureOrigin() ? "__Host-velune_session" : "velune_session";

function cookie(value: string, maxAge: number): string {
  const parts = [`${sessionCookieName()}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  parts.push(`Max-Age=${maxAge}`);
  if (secureOrigin()) parts.push("Secure");
  return parts.join("; ");
}

export const clearedSessionCookie = () => cookie("", 0);

export function tokenFromCookies(header: string | null): string | undefined {
  const name = sessionCookieName();
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=") || undefined;
  }
  return undefined;
}

export function customerFromToken(token: string | undefined): Customer | undefined {
  if (!token) return undefined;
  const session = get<CustomerSession>("customer_sessions", sha256(token));
  if (!session || session.expiresAt < nowSec()) return undefined;
  return get<Customer>("customers", session.customerId);
}

export const customerFromCookies = (header: string | null) =>
  customerFromToken(tokenFromCookies(header));

function sessionFromCookies(header: string | null): CustomerSession | undefined {
  const token = tokenFromCookies(header);
  const session = token ? get<CustomerSession>("customer_sessions", sha256(token)) : undefined;
  return session && session.expiresAt >= nowSec() ? session : undefined;
}

// Paying in the chat needs a proof this recent (ADR-021); the session alone does for the rest.
export const CHAT_PAY_FRESH_SECONDS = 3600;

// Until when (unix seconds) the session counts as freshly proven: 0 when there is no session or
// no proof in it, so it fails closed and asks once.
export function sessionProvenUntil(header: string | null): number {
  const confirmedAt = sessionFromCookies(header)?.confirmedAt;
  return confirmedAt ? confirmedAt + CHAT_PAY_FRESH_SECONDS : 0;
}

export const isSessionFresh = (header: string | null, now = nowSec()) =>
  now < sessionProvenUntil(header);

// Called only after confirmIdentity succeeded for this session's customer.
export function touchSessionConfirmation(header: string | null, now = nowSec()): void {
  const session = sessionFromCookies(header);
  if (session)
    put<CustomerSession>("customer_sessions", session.id, { ...session, confirmedAt: now });
}

export const customerById = (id: string | undefined) =>
  id ? get<Customer>("customers", id) : undefined;

// `proven`: this sign-in is itself a proof, a password or a passkey that verified the user (ADR-021).
function startSession(customer: Customer, proven: boolean): string {
  removeExpired("customer_sessions", nowSec());
  // An account keeps its newest twenty sessions: a script that signs in again and again must not
  // grow the table without end (F51).
  const held = findBy<CustomerSession>("customer_sessions", "customerId", customer.id);
  for (const old of held.slice(SESSIONS_PER_CUSTOMER - 1)) remove("customer_sessions", old.id);
  const token = secret();
  const now = nowSec();
  put<CustomerSession>("customer_sessions", sha256(token), {
    id: sha256(token),
    customerId: customer.id,
    expiresAt: now + SESSION_TTL,
    createdAt: now,
    ...(proven ? { confirmedAt: now } : {}),
  });
  return cookie(token, SESSION_TTL);
}

// --- known browsers ---------------------------------------------------------------------------

// A browser that signed in to an account keeps a token of its own, stored as its SHA-256: once
// others' wrong passwords use up the account's tries, that browser still signs in, under a count
// of its own (F43). Sign-out keeps it, since it marks the browser, not the session. One token
// serves every account the browser signs in to, each with a row of its own: a browser that
// switches accounts must not mint a token per switch and push the account's other browsers out.
type KnownDevice = { id: string; customerId: string; browser: string; expiresAt: number };
const DEVICE_TTL = 90 * 24 * 3600;
const DEVICES_MAX = 10;
const deviceId = (token: string, customerId: string) => sha256(`${customerId}:${token}`);

export const deviceCookieName = () => (secureOrigin() ? "__Host-velune_device" : "velune_device");

function deviceToken(header: string | null): string | undefined {
  const name = deviceCookieName();
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=") || undefined;
  }
  return undefined;
}

/** The stored id of this browser's token, when a sign-in to this account gave it. */
function knownDevice(header: string | null, customerId: string): string | undefined {
  const token = deviceToken(header);
  const device = token ? get<KnownDevice>("known_devices", deviceId(token, customerId)) : undefined;
  return device && device.customerId === customerId && device.expiresAt >= nowSec()
    ? device.id
    : undefined;
}

/** The cookie that marks this browser as one that signed in to the account. */
export function rememberDevice(customer: Customer, header: string | null): string {
  removeExpired("known_devices", nowSec());
  // Only a token this server gave on a sign-in is kept: any other value is replaced.
  const held = deviceToken(header);
  const issued = held && findBy<KnownDevice>("known_devices", "browser", sha256(held)).length > 0;
  const token = held && issued ? held : secret();
  const id = deviceId(token, customer.id);
  put<KnownDevice>("known_devices", id, {
    id,
    customerId: customer.id,
    browser: sha256(token),
    expiresAt: nowSec() + DEVICE_TTL,
  });
  // The account's newest ten: each sign-in from a new browser adds one.
  const devices = findBy<KnownDevice>("known_devices", "customerId", customer.id);
  for (const old of devices.sort((a, b) => b.expiresAt - a.expiresAt).slice(DEVICES_MAX))
    remove("known_devices", old.id);
  const parts = [`${deviceCookieName()}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  parts.push(`Max-Age=${DEVICE_TTL}`);
  if (secureOrigin()) parts.push("Secure");
  return parts.join("; ");
}

export function signOut(header: string | null): string {
  const token = tokenFromCookies(header);
  if (token) remove("customer_sessions", sha256(token));
  return clearedSessionCookie();
}

// --- failed attempts --------------------------------------------------------------------------

const WINDOW_MS = 15 * 60_000;
const FAILURES_MAX = 10;
const SIGNUPS_MAX = 10;
export const SIGNINS_MAX = 30;
const TRACKED_MAX = 10_000;
type Count = { start: number; count: number };
// Addresses' counters live in memory, bounded; an account's (`account:<id>`) in the database. Any
// caller can add address keys, so a full map drops some: never an account's guess counter, or a
// flood of new addresses would give an attacker ten more guesses each time (F24).
const failures = new Map<string, Count>();
const ACCOUNT_FAILURES = "signin_failures";

function entryOf(key: string): Count | undefined {
  return key.startsWith("account:") ? get<Count>(ACCOUNT_FAILURES, key) : failures.get(key);
}

function saveEntry(key: string, entry: Count): void {
  if (key.startsWith("account:")) {
    // A count lives one window: each known browser adds a key, so spent ones must go.
    removeExpired(ACCOUNT_FAILURES, nowSec());
    put(ACCOUNT_FAILURES, key, {
      id: key,
      ...entry,
      expiresAt: Math.ceil((entry.start + WINDOW_MS) / 1000),
    });
    return;
  }
  if (!failures.has(key) && failures.size >= TRACKED_MAX) {
    const now = Date.now();
    for (const [tracked, { start }] of failures)
      if (now - start > WINDOW_MS) failures.delete(tracked);
    if (failures.size >= TRACKED_MAX) failures.delete(failures.keys().next().value!);
  }
  failures.set(key, entry);
}

function tooMany(key: string, max: number): number | undefined {
  const entry = entryOf(key);
  if (!entry || Date.now() - entry.start > WINDOW_MS || entry.count < max) return undefined;
  return Math.ceil((entry.start + WINDOW_MS - Date.now()) / 1000);
}

function countFailure(key: string): void {
  const entry = entryOf(key);
  const live = entry !== undefined && Date.now() - entry.start <= WINDOW_MS;
  saveEntry(
    key,
    live ? { start: entry.start, count: entry.count + 1 } : { start: Date.now(), count: 1 },
  );
}

function uncountFailure(key: string): void {
  const entry = entryOf(key);
  if (entry && entry.count > 0) saveEntry(key, { start: entry.start, count: entry.count - 1 });
}

export const trackedFailureKeys = () => failures.size;
export const forgetFailures = () => failures.clear();

function refuseWhenLimited(keys: [string, number][]): void {
  for (const [key, max] of keys) {
    const retry = tooMany(key, max);
    if (retry)
      throw new CustomerError(
        429,
        "too_many_attempts",
        "Too many attempts; try again later",
        retry,
      );
  }
}

// --- password accounts ------------------------------------------------------------------------

function field(body: unknown, name: string): string {
  const value = isRecord(body) ? body[name] : undefined;
  return typeof value === "string" ? value : "";
}

export async function signUp(body: unknown, address: string) {
  refuseWhenLimited([[`signup:${address}`, SIGNUPS_MAX]]);
  const email = field(body, "email").trim().toLowerCase();
  const name = field(body, "name").trim().slice(0, 80);
  const password = field(body, "password");
  if (!EMAIL.test(email) || email.length > 254)
    throw new CustomerError(400, "invalid_email", "Enter a valid email address");
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX)
    throw new CustomerError(
      400,
      "weak_password",
      `Use a password of ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`,
    );
  // Every attempt costs an argon2id hash, so attempts count whether or not they succeed.
  countFailure(`signup:${address}`);
  if (findBy<Customer>("customers", "email", email).length)
    throw new CustomerError(409, "email_taken", "An account already uses this email");
  const customer: Customer = {
    id: newId("cus"),
    email,
    name: name || email.split("@")[0]!,
    passwordHash: await Bun.password.hash(password, { algorithm: "argon2id" }),
    webauthnUserId: secret(32),
    createdAt: new Date().toISOString(),
  };
  // Checked again after the await: two sign-ups with one email at once keep only the first.
  if (findBy<Customer>("customers", "email", email).length)
    throw new CustomerError(409, "email_taken", "An account already uses this email");
  put("customers", customer.id, customer);
  return { customer, cookie: startSession(customer, true) };
}

// The Pay modal's email check (ADR-020): whether an address has an account, nothing about it.
export const hasAccount = (email: string): boolean =>
  findBy<Customer>("customers", "email", email.trim().toLowerCase()).length > 0;

// Unknown emails are checked against this hash too, so both failures take the same time.
let decoy: Promise<string> | undefined;

export async function signIn(body: unknown, address: string, cookies: string | null = null) {
  const email = field(body, "email").trim().toLowerCase();
  const password = field(body, "password");
  // Only a well-formed email names an account (sign-up checks the same), and only an account's
  // failures are counted by account: a caller-chosen email is never a key held in memory (F23).
  const customer =
    EMAIL.test(email) && email.length <= 254
      ? findBy<Customer>("customers", "email", email)[0]
      : undefined;
  // A browser this account signed in on counts apart, so strangers' failures never lock it out;
  // any other browser shares the account's count (F43). Both live in the database.
  const device = customer ? knownDevice(cookies, customer.id) : undefined;
  const keys = [
    `ip:${address}`,
    ...(customer
      ? [device ? `account:${customer.id}:device:${device}` : `account:${customer.id}`]
      : []),
  ];
  // Every attempt also counts for its address (an IPv6 /64 is one), the right ones too: each
  // runs argon2id and a right one stores a session, so an address with an account of its own
  // must not ask for them without end (F51).
  const attempts = `signin:${clientKey(address)}`;
  refuseWhenLimited([
    [attempts, SIGNINS_MAX],
    ...keys.map((key): [string, number] => [key, FAILURES_MAX]),
  ]);
  // Counted before the hash is checked, with nothing awaited since the limit check: a burst of
  // attempts sent at once meets the limit one by one. A right password takes its count back.
  countFailure(attempts);
  for (const key of keys) countFailure(key);
  decoy ??= Bun.password.hash(secret(), { algorithm: "argon2id" });
  const valid = await Bun.password.verify(
    password.slice(0, PASSWORD_MAX),
    customer?.passwordHash ?? (await decoy),
  );
  if (!customer || !valid) throw new CustomerError(401, "invalid_login", "Wrong email or password");
  for (const key of keys) uncountFailure(key);
  return { customer, cookie: startSession(customer, true) };
}

// --- passkeys ---------------------------------------------------------------------------------

// WebAuthn takes no IP address as an RP ID, so a loopback run serves passkeys on localhost: open
// the store at http://localhost:<port> to use them there.
const rp = () => {
  const url = new URL(config().publicOrigin);
  if (url.hostname === "127.0.0.1" || url.hostname === "[::1]") url.hostname = "localhost";
  return { id: url.hostname, origin: url.origin };
};

export const passkeysOf = (customerId: string) =>
  findBy<Passkey>("passkeys", "customerId", customerId);

let lastIssued = 0;

function storeChallenge(
  challenge: Omit<Challenge, "id" | "expiresAt" | "owner">,
  owner: string,
): string {
  removeExpired("webauthn_challenges", nowSec());
  const held = findBy<Challenge>("webauthn_challenges", "owner", owner).sort(
    (a, b) => (a.issued ?? 0) - (b.issued ?? 0),
  );
  for (const old of held.slice(0, Math.max(0, held.length - CHALLENGES_PER_OWNER + 1)))
    remove("webauthn_challenges", old.id);
  if (count("webauthn_challenges") >= CHALLENGES_MAX)
    throw new CustomerError(503, "temporarily_unavailable", "Too many sign-ins at once; retry");
  const id = newId("wch");
  // Microseconds that only grow: two challenges of one millisecond still give way oldest first.
  lastIssued = Math.max(Date.now() * 1000, lastIssued + 1);
  put<Challenge>("webauthn_challenges", id, {
    ...challenge,
    id,
    owner,
    issued: lastIssued,
    expiresAt: nowSec() + CHALLENGE_TTL,
  });
  return id;
}

// Single use: the challenge is deleted before it is checked, so a replay finds nothing.
function takeChallenge(id: unknown, purpose: Challenge["purpose"]): Challenge {
  const challenge = typeof id === "string" ? get<Challenge>("webauthn_challenges", id) : undefined;
  if (challenge) remove("webauthn_challenges", challenge.id);
  if (!challenge || challenge.purpose !== purpose || challenge.expiresAt < nowSec())
    throw new CustomerError(401, "invalid_passkey", "This passkey request expired; start again");
  return challenge;
}

export async function registrationOptions(customer: Customer) {
  const existing = passkeysOf(customer.id);
  if (existing.length >= PASSKEYS_MAX)
    throw new CustomerError(409, "too_many_passkeys", `At most ${PASSKEYS_MAX} passkeys`);
  const options = await generateRegistrationOptions({
    rpName: "Atelier Velune",
    rpID: rp().id,
    userName: customer.email,
    userID: Buffer.from(customer.webauthnUserId, "base64url"),
    userDisplayName: customer.name,
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  const challengeId = storeChallenge(
    { challenge: options.challenge, purpose: "register", customerId: customer.id },
    `customer:${customer.id}`,
  );
  return { challengeId, options };
}

export async function verifyRegistration(customer: Customer, body: unknown) {
  const challenge = takeChallenge(isRecord(body) ? body.challengeId : undefined, "register");
  if (challenge.customerId !== customer.id)
    throw new CustomerError(401, "invalid_passkey", "This passkey request is not yours");
  const response = isRecord(body) ? body.response : undefined;
  let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    result = await verifyRegistrationResponse({
      response: response as Parameters<typeof verifyRegistrationResponse>[0]["response"],
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp().origin,
      expectedRPID: rp().id,
      requireUserVerification: false,
    });
  } catch {
    throw new CustomerError(401, "invalid_passkey", "The passkey could not be verified");
  }
  if (!result.verified)
    throw new CustomerError(401, "invalid_passkey", "The passkey could not be verified");
  const { credential } = result.registrationInfo;
  if (get<Passkey>("passkeys", credential.id))
    throw new CustomerError(409, "passkey_exists", "This passkey is already registered");
  return put<Passkey>("passkeys", credential.id, {
    id: credential.id,
    customerId: customer.id,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    transports: credential.transports,
    createdAt: new Date().toISOString(),
  });
}

export async function loginOptions(address: string) {
  const options = await generateAuthenticationOptions({
    rpID: rp().id,
    userVerification: "preferred",
  });
  const challengeId = storeChallenge(
    { challenge: options.challenge, purpose: "login" },
    `client:${sha256(clientKey(address))}`,
  );
  return { challengeId, options };
}

export async function verifyLogin(body: unknown) {
  const challenge = takeChallenge(isRecord(body) ? body.challengeId : undefined, "login");
  const { passkey, response } = passkeyOf(body);
  const customer = customerById(passkey?.customerId);
  if (!passkey || !customer)
    throw new CustomerError(401, "invalid_passkey", "This passkey is not registered here");
  const userVerified = await checkAssertion(challenge, passkey, response, false);
  return { customer, cookie: startSession(customer, userVerified) };
}

function passkeyOf(body: unknown) {
  const response = isRecord(body) && isRecord(body.response) ? body.response : undefined;
  const passkey =
    typeof response?.id === "string" ? get<Passkey>("passkeys", response.id) : undefined;
  return { passkey, response };
}

// Answers whether the device verified the user, with a code or biometrics.
async function checkAssertion(
  challenge: Challenge,
  passkey: Passkey,
  response: unknown,
  requireUserVerification: boolean,
): Promise<boolean> {
  let result: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    result = await verifyAuthenticationResponse({
      response: response as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp().origin,
      expectedRPID: rp().id,
      credential: {
        id: passkey.id,
        publicKey: Buffer.from(passkey.publicKey, "base64url"),
        counter: passkey.counter,
        transports: passkey.transports,
      },
      requireUserVerification,
    });
  } catch {
    throw new CustomerError(401, "invalid_passkey", "The passkey could not be verified");
  }
  if (!result.verified)
    throw new CustomerError(401, "invalid_passkey", "The passkey could not be verified");
  put("passkeys", passkey.id, {
    ...passkey,
    counter: result.authenticationInfo.newCounter,
    lastUsedAt: new Date().toISOString(),
  });
  return result.authenticationInfo.userVerified;
}

// --- step-up confirmation -----------------------------------------------------------------------

// A signed-in session is not enough to let an agent spend more (owner, 2026-11-18), nor to add a
// passkey that could later confirm that: the shopper proves it again with the account password or
// one of its own passkeys, verified on the device.
export async function confirmOptions(customer: Customer) {
  const passkeys = passkeysOf(customer.id);
  if (!passkeys.length)
    throw new CustomerError(409, "no_passkey", "This account has no passkey; use the password");
  const options = await generateAuthenticationOptions({
    rpID: rp().id,
    allowCredentials: passkeys.map((p) => ({ id: p.id, transports: p.transports })),
    userVerification: "required",
  });
  const challengeId = storeChallenge(
    { challenge: options.challenge, purpose: "confirm", customerId: customer.id },
    `customer:${customer.id}`,
  );
  return { challengeId, options };
}

export async function confirmIdentity(
  customer: Customer,
  confirm: unknown,
  address: string,
  cookies: string | null = null,
) {
  if (isRecord(confirm) && typeof confirm.password === "string") {
    // The sign-in limits apply, with this browser's count when the account signed in on it (F43):
    // a stolen session alone must not become a way to guess the password.
    const device = knownDevice(cookies, customer.id);
    const keys = [
      `ip:${address}`,
      device ? `account:${customer.id}:device:${device}` : `account:${customer.id}`,
    ];
    refuseWhenLimited(keys.map((key) => [key, FAILURES_MAX]));
    for (const key of keys) countFailure(key);
    const valid = await Bun.password.verify(
      confirm.password.slice(0, PASSWORD_MAX),
      customer.passwordHash,
    );
    if (!valid) throw new CustomerError(401, "invalid_login", "Wrong password");
    for (const key of keys) uncountFailure(key);
    return "password" as const;
  }
  if (isRecord(confirm) && confirm.challengeId !== undefined) {
    const challenge = takeChallenge(confirm.challengeId, "confirm");
    if (challenge.customerId !== customer.id)
      throw new CustomerError(401, "invalid_passkey", "This passkey request is not yours");
    const { passkey, response } = passkeyOf(confirm);
    if (!passkey || passkey.customerId !== customer.id)
      throw new CustomerError(401, "invalid_passkey", "This passkey is not one of this account's");
    await checkAssertion(challenge, passkey, response, true);
    return "passkey" as const;
  }
  throw new CustomerError(
    401,
    "confirmation_required",
    "Confirm it is you with your password or a passkey",
  );
}

export function removePasskey(customer: Customer, id: string): boolean {
  const passkey = get<Passkey>("passkeys", id);
  if (!passkey || passkey.customerId !== customer.id) return false;
  remove("passkeys", id);
  return true;
}
