// Spec: knowledge/components/adyen-digital.md
// The checkout setup this browser last used on each flow, and the setups saved under a name
// (ADR-037). They live in localStorage only and hold the market, the amount and the checkout
// choices: never a server profile, a key or anything Adyen issued. Every field is read back
// against the lists the settings offer, so a stale, edited or foreign value is dropped and the
// browser's defaults apply instead; storage that cannot be read or written (a private window, a
// full quota) leaves the defaults and costs nothing else.
import {
  currencyForCountry,
  defaultAmountForCurrency,
  localeForCountry,
} from "@suite/platform/markets.ts";
import {
  CURRENCY_OPTIONS,
  detectInitialCountry,
  LOCALE_OPTIONS,
  MARKETS,
  type RecurringModel,
  VALIDITY_OPTIONS,
} from "./flow-helpers.ts";
import { type Flow, isFlow } from "./flows.ts";

export type Integration = "dropin" | "component";

export interface Market {
  country: string;
  locale: string;
  currency: string;
  /** Minor units. */
  amount: number;
}

export interface Setup extends Market {
  integration: Integration;
  componentType: string;
  /** False sends nativeThreeDS "disabled": the challenge becomes a redirect. */
  nativeThreeDS: boolean;
  validityHours: number;
  reusable: boolean;
  recurringModel: RecurringModel;
}

export interface Preset {
  id: string;
  name: string;
  flow: Flow;
  setup: Setup;
  updatedAt: string;
}

export type SetupStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const LAST_SETUP_KEY = "adyen-digital:setup:last:v1";
export const PRESETS_KEY = "adyen-digital:setup:presets:v1";
export const MAX_PRESETS = 15;
export const PRESET_NAME_MAX = 40;

const COUNTRIES = new Set<string>(MARKETS.map(([code]) => code));
const LOCALES = new Set(LOCALE_OPTIONS);
const CURRENCIES = new Set(CURRENCY_OPTIONS);
const VALIDITIES = new Set(VALIDITY_OPTIONS.map(([hours]) => hours));
const RECURRING_MODELS = new Set<string>(["UnscheduledCardOnFile", "Subscription"]);
// Adyen's payment method types: "scheme", "klarna_paynow", "onlineBanking_PL" and the like.
const COMPONENT_TYPE = /^[A-Za-z0-9_.-]{1,64}$/;
const ID = /^[A-Za-z0-9-]{8,64}$/;
const CONTROL = /[\p{Cc}\p{Cf}]/gu;

/** The browser's storage, or null when the page may not use it. */
export function localStore(): SetupStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readMarket(value: unknown): Market | null {
  if (!isRecord(value)) return null;
  const { country, locale, currency, amount } = value;
  if (typeof country !== "string" || !COUNTRIES.has(country)) return null;
  if (typeof locale !== "string" || !LOCALES.has(locale)) return null;
  if (typeof currency !== "string" || !CURRENCIES.has(currency)) return null;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0) return null;
  return { country, locale, currency, amount };
}

/** A whole setup, or null when any field is missing or not one the settings offer. */
export function readSetup(value: unknown): Setup | null {
  const market = readMarket(value);
  if (!market || !isRecord(value)) return null;
  const { integration, componentType, nativeThreeDS, validityHours, reusable, recurringModel } =
    value;
  if (integration !== "dropin" && integration !== "component") return null;
  if (typeof componentType !== "string" || !COMPONENT_TYPE.test(componentType)) return null;
  if (typeof nativeThreeDS !== "boolean" || typeof reusable !== "boolean") return null;
  if (typeof validityHours !== "number" || !VALIDITIES.has(validityHours)) return null;
  if (typeof recurringModel !== "string" || !RECURRING_MODELS.has(recurringModel)) return null;
  return {
    ...market,
    integration,
    componentType,
    nativeThreeDS,
    validityHours,
    reusable,
    recurringModel: recurringModel as RecurringModel,
  };
}

function readJson(storage: SetupStorage | null, key: string): unknown {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: SetupStorage | null, key: string, value: unknown): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** What a flow opens with when this browser has nothing saved: the market its languages suggest. */
export function defaultSetup(flow: Flow): Setup {
  const country = detectInitialCountry(flow);
  const currency = currencyForCountry(country);
  return {
    country,
    locale: localeForCountry(country),
    currency,
    amount: defaultAmountForCurrency(currency),
    integration: "dropin",
    componentType: "scheme",
    nativeThreeDS: true,
    validityHours: 24,
    reusable: false,
    recurringModel: "UnscheduledCardOnFile",
  };
}

/**
 * The flow's own last setup; failing that, the last market any flow used, over the defaults;
 * failing that, nothing.
 */
export function readLastSetup(flow: Flow, storage = localStore()): Partial<Setup> | null {
  const stored = readJson(storage, LAST_SETUP_KEY);
  if (!isRecord(stored)) return null;
  const flows = isRecord(stored.flows) ? stored.flows : {};
  return readSetup(flows[flow]) ?? readMarket(stored.market);
}

/** The setup a flow starts with; an integration the address names wins over the stored one. */
export function initialSetup(
  flow: Flow,
  requestedIntegration?: Integration,
  storage = localStore(),
): Setup {
  const setup = { ...defaultSetup(flow), ...readLastSetup(flow, storage) };
  return requestedIntegration ? { ...setup, integration: requestedIntegration } : setup;
}

export function saveLastSetup(flow: Flow, setup: Setup, storage = localStore()): boolean {
  if (!readSetup(setup)) return false;
  const stored = readJson(storage, LAST_SETUP_KEY);
  const flows: Record<string, Setup> = {};
  if (isRecord(stored) && isRecord(stored.flows)) {
    for (const [name, value] of Object.entries(stored.flows)) {
      const kept = isFlow(name) ? readSetup(value) : null;
      if (kept) flows[name] = kept;
    }
  }
  flows[flow] = setup;
  const { country, locale, currency, amount } = setup;
  return writeJson(storage, LAST_SETUP_KEY, {
    flows,
    market: { country, locale, currency, amount },
  });
}

export function clearLastSetup(storage = localStore()): void {
  try {
    storage?.removeItem(LAST_SETUP_KEY);
  } catch {
    // Nothing to clear when it was never writable.
  }
}

/** A name as the list shows it: no control or format characters, one space between words. */
export function cleanPresetName(text: string): string {
  return [...text.replace(CONTROL, " ").replace(/\s+/gu, " ").trim()]
    .slice(0, PRESET_NAME_MAX)
    .join("")
    .trim();
}

function readPreset(value: unknown): Preset | null {
  if (!isRecord(value)) return null;
  const { id, name, flow, setup, updatedAt } = value;
  if (typeof id !== "string" || !ID.test(id)) return null;
  if (typeof name !== "string" || !name || cleanPresetName(name) !== name) return null;
  if (typeof flow !== "string" || !isFlow(flow)) return null;
  if (typeof updatedAt !== "string" || Number.isNaN(Date.parse(updatedAt))) return null;
  const checked = readSetup(setup);
  return checked ? { id, name, flow, setup: checked, updatedAt } : null;
}

export function readPresets(storage = localStore()): Preset[] {
  const stored = readJson(storage, PRESETS_KEY);
  if (!Array.isArray(stored)) return [];
  const presets: Preset[] = [];
  const ids = new Set<string>();
  for (const value of stored) {
    const preset = readPreset(value);
    if (!preset || ids.has(preset.id)) continue;
    ids.add(preset.id);
    presets.push(preset);
    if (presets.length === MAX_PRESETS) break;
  }
  return presets;
}

export type PresetChange = { presets: Preset[] } | { error: string };

const sameName = (preset: Preset, flow: Flow, name: string) =>
  preset.flow === flow && preset.name.toLocaleLowerCase() === name.toLocaleLowerCase();

/** Adds a named setup for a flow, newest first; refused past fifteen or on a name already used. */
export function addPreset(
  presets: Preset[],
  input: { name: string; flow: Flow; setup: Setup },
  now = new Date(),
  id: string = crypto.randomUUID(),
): PresetChange {
  const name = cleanPresetName(input.name);
  if (!name) return { error: "Give the setup a name." };
  if (!readSetup(input.setup)) return { error: "This setup cannot be saved." };
  if (presets.length >= MAX_PRESETS)
    return { error: `${MAX_PRESETS} setups are saved; delete one to save another.` };
  if (presets.some((preset) => sameName(preset, input.flow, name)))
    return { error: `"${name}" is already saved; update it instead.` };
  const preset = { id, name, flow: input.flow, setup: input.setup, updatedAt: now.toISOString() };
  return { presets: [preset, ...presets] };
}

export function overwritePreset(
  presets: Preset[],
  id: string,
  setup: Setup,
  now = new Date(),
): PresetChange {
  if (!readSetup(setup)) return { error: "This setup cannot be saved." };
  if (!presets.some((preset) => preset.id === id)) return { error: "That setup is gone." };
  return {
    presets: presets.map((preset) =>
      preset.id === id ? { ...preset, setup, updatedAt: now.toISOString() } : preset,
    ),
  };
}

export function removePreset(presets: Preset[], id: string): Preset[] {
  return presets.filter((preset) => preset.id !== id);
}

export function writePresets(presets: Preset[], storage = localStore()): boolean {
  return writeJson(storage, PRESETS_KEY, presets.slice(0, MAX_PRESETS));
}
