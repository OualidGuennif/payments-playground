// Spec: knowledge/components/adyen-digital.md
import { describe, expect, test } from "bun:test";
import {
  addPreset,
  cleanPresetName,
  clearLastSetup,
  defaultSetup,
  initialSetup,
  LAST_SETUP_KEY,
  MAX_PRESETS,
  overwritePreset,
  PRESETS_KEY,
  type Preset,
  readLastSetup,
  readPresets,
  removePreset,
  type Setup,
  type SetupStorage,
  saveLastSetup,
  writePresets,
} from "./setup-persistence.ts";

function memory(): SetupStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const broken: SetupStorage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

const JAPAN: Setup = {
  country: "JP",
  locale: "ja-JP",
  currency: "JPY",
  amount: 5000,
  integration: "component",
  componentType: "scheme",
  nativeThreeDS: false,
  validityHours: 24,
  reusable: false,
  recurringModel: "UnscheduledCardOnFile",
};

describe("the last setup", () => {
  test("survives a reload per flow, and lends its market to a flow with none of its own", () => {
    const storage = memory();
    expect(saveLastSetup("sessions", JAPAN, storage)).toBe(true);
    expect(initialSetup("sessions", undefined, storage)).toEqual(JAPAN);
    const advanced = initialSetup("advanced", undefined, storage);
    expect(advanced).toEqual({
      ...defaultSetup("advanced"),
      country: "JP",
      locale: "ja-JP",
      currency: "JPY",
      amount: 5000,
    });
  });

  test("an integration the address names wins over the stored one, and only that", () => {
    const storage = memory();
    saveLastSetup("sessions", JAPAN, storage);
    // The redirect return's "New payment" names the order's integration.
    expect(initialSetup("sessions", "dropin", storage)).toEqual({
      ...JAPAN,
      integration: "dropin",
    });
  });

  test("disabled, failing or empty storage gives the browser's defaults", () => {
    expect(initialSetup("sessions", undefined, null)).toEqual(defaultSetup("sessions"));
    expect(initialSetup("sessions", undefined, broken)).toEqual(defaultSetup("sessions"));
    expect(initialSetup("advanced", undefined, memory())).toEqual(defaultSetup("advanced"));
    expect(saveLastSetup("sessions", JAPAN, broken)).toBe(false);
    expect(saveLastSetup("sessions", JAPAN, null)).toBe(false);
    expect(() => clearLastSetup(broken)).not.toThrow();
  });

  test("a malformed or edited value is dropped, never passed on", () => {
    const storage = memory();
    storage.setItem(LAST_SETUP_KEY, "{not json");
    expect(readLastSetup("sessions", storage)).toBeNull();
    for (const edit of [
      { country: "XX" },
      { locale: "xx-XX" },
      { currency: "BTC" },
      { amount: -1 },
      { amount: 1.5 },
      { amount: "500" },
      { amount: Number.MAX_SAFE_INTEGER + 2 },
      { integration: "hosted" },
      { componentType: "<img src=x onerror=alert(1)>" },
      { nativeThreeDS: "false" },
      { validityHours: 5 },
      { reusable: 1 },
      { recurringModel: "CardOnFile" },
    ]) {
      storage.setItem(
        LAST_SETUP_KEY,
        JSON.stringify({ flows: { sessions: { ...JAPAN, ...edit } } }),
      );
      expect(initialSetup("sessions", undefined, storage)).toEqual(defaultSetup("sessions"));
    }
    expect(saveLastSetup("sessions", { ...JAPAN, country: "XX" }, storage)).toBe(false);
  });

  test("a bad market falls back to the defaults, and a saved flow keeps the others' setups", () => {
    const storage = memory();
    storage.setItem(LAST_SETUP_KEY, JSON.stringify({ flows: {}, market: { country: "FR" } }));
    expect(readLastSetup("mit", storage)).toBeNull();
    saveLastSetup("pay-by-link", { ...JAPAN, validityHours: 168, reusable: true }, storage);
    saveLastSetup(
      "sessions",
      { ...JAPAN, country: "FR", locale: "fr-FR", currency: "EUR" },
      storage,
    );
    expect(readLastSetup("pay-by-link", storage)).toMatchObject({
      validityHours: 168,
      reusable: true,
    });
    expect(readLastSetup("mit", storage)).toEqual({
      country: "FR",
      locale: "fr-FR",
      currency: "EUR",
      amount: 5000,
    });
  });

  test("Reset forgets the last setups and keeps the saved ones", () => {
    const storage = memory();
    saveLastSetup("sessions", JAPAN, storage);
    const change = addPreset([], { name: "Japan", flow: "sessions", setup: JAPAN });
    if ("error" in change) throw new Error(change.error);
    writePresets(change.presets, storage);
    clearLastSetup(storage);
    expect(storage.data.has(LAST_SETUP_KEY)).toBe(false);
    expect(readPresets(storage)).toHaveLength(1);
  });
});

describe("saved setups", () => {
  const at = new Date("2026-12-11T12:00:00Z");
  const added = (presets: Preset[], name: string, flow: Preset["flow"] = "sessions") => {
    const change = addPreset(presets, { name, flow, setup: JAPAN }, at);
    if ("error" in change) throw new Error(change.error);
    return change.presets;
  };

  test("save, read back, overwrite and delete", () => {
    const storage = memory();
    let presets = added([], "Japan, Components");
    presets = added(presets, "Japan, Components", "advanced");
    expect(writePresets(presets, storage)).toBe(true);
    expect(readPresets(storage)).toEqual(presets);
    const [first] = presets;
    const changed = overwritePreset(presets, first.id, { ...JAPAN, amount: 9900 }, at);
    if ("error" in changed) throw new Error(changed.error);
    expect(changed.presets[0].setup.amount).toBe(9900);
    expect(overwritePreset(presets, "missing-id-0000", JAPAN)).toEqual({
      error: "That setup is gone.",
    });
    expect(removePreset(changed.presets, first.id).map((preset) => preset.flow)).toEqual([
      "sessions",
    ]);
  });

  test("a name is cleaned, capped at 40 and unique per flow; fifteen at most", () => {
    expect(cleanPresetName("  Japan\u0000‮  3DS\n redirect ")).toBe("Japan 3DS redirect");
    expect([...cleanPresetName("é".repeat(60))]).toHaveLength(40);
    expect(addPreset([], { name: " ​ ", flow: "sessions", setup: JAPAN })).toEqual({
      error: "Give the setup a name.",
    });
    const one = added([], "Japan");
    expect(addPreset(one, { name: "JAPAN", flow: "sessions", setup: JAPAN })).toMatchObject({
      error: expect.stringContaining("already saved"),
    });
    let full: Preset[] = [];
    for (let i = 0; i < MAX_PRESETS; i += 1) full = added(full, `Setup ${i}`);
    expect(addPreset(full, { name: "One more", flow: "sessions", setup: JAPAN })).toEqual({
      error: "15 setups are saved; delete one to save another.",
    });
    expect(
      addPreset([], { name: "Bad", flow: "sessions", setup: { ...JAPAN, amount: 0 } }),
    ).toEqual({
      error: "This setup cannot be saved.",
    });
  });

  test("a stored list drops what it cannot trust and keeps fifteen", () => {
    const storage = memory();
    const good = added([], "Japan")[0];
    storage.setItem(
      PRESETS_KEY,
      JSON.stringify([
        good,
        good,
        { ...good, id: "short" },
        { ...good, id: crypto.randomUUID(), name: "<b>x</b>\u0007" },
        { ...good, id: crypto.randomUUID(), flow: "admin" },
        { ...good, id: crypto.randomUUID(), setup: { ...JAPAN, currency: "XXX" } },
        { ...good, id: crypto.randomUUID(), updatedAt: "yesterday" },
        ...Array.from({ length: 20 }, (_, i) => ({
          ...good,
          id: crypto.randomUUID(),
          name: `N${i}`,
        })),
      ]),
    );
    const presets = readPresets(storage);
    expect(presets).toHaveLength(MAX_PRESETS);
    expect(presets[0]).toEqual(good);
    expect(new Set(presets.map((preset) => preset.id)).size).toBe(MAX_PRESETS);
    storage.setItem(PRESETS_KEY, JSON.stringify({ not: "a list" }));
    expect(readPresets(storage)).toEqual([]);
    expect(readPresets(broken)).toEqual([]);
    expect(writePresets([good], broken)).toBe(false);
  });
});
