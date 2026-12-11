"use client";
// Spec: knowledge/components/adyen-digital.md
// Saved checkout setups (ADR-037): the settings sheet saves the current setup under a name, and
// applies, updates or deletes one; the scenario bar offers this flow's saved setups in one select.
// They stay in this browser (checkout/setup-persistence.ts). A setup saved on another flow opens
// that flow with it. "Reset to defaults" forgets the last setups, never the saved ones.
import { formatMinorAmount } from "@suite/ui/client.ts";
import { Field } from "@suite/ui/components.tsx";
import { type FormEvent, useEffect, useState } from "react";
import { type Flow, flowInfo } from "../../checkout/flows.ts";
import {
  addPreset,
  cleanPresetName,
  MAX_PRESETS,
  overwritePreset,
  PRESET_NAME_MAX,
  PRESETS_KEY,
  type Preset,
  type PresetChange,
  readPresets,
  removePreset,
  type Setup,
  saveLastSetup,
  writePresets,
} from "../../checkout/setup-persistence.ts";

export type SavedSetups = {
  list: Preset[];
  /** Applies a change; answers why it was refused, or null. */
  commit: (change: PresetChange) => string | null;
};

/** The saved setups, kept in step with other tabs of this browser. */
export function useSavedSetups(): SavedSetups {
  const [list, setList] = useState<Preset[]>(() => readPresets());
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key === PRESETS_KEY) setList(readPresets());
    };
    globalThis.addEventListener("storage", sync);
    return () => globalThis.removeEventListener("storage", sync);
  }, []);
  return {
    list,
    commit(change) {
      if ("error" in change) return change.error;
      if (!writePresets(change.presets)) return "This browser does not let the page save setups.";
      setList(change.presets);
      return null;
    },
  };
}

function summary(preset: Preset): string {
  const info = flowInfo(preset.flow);
  const { setup } = preset;
  const parts = [info.title, setup.country, formatMinorAmount(setup.amount, setup.currency)];
  if (info.hasIntegration) parts.push(setup.integration === "dropin" ? "Drop-in" : "Components");
  if ((preset.flow === "sessions" || preset.flow === "advanced") && !setup.nativeThreeDS)
    parts.push("3DS redirect");
  return parts.join(" · ");
}

export function SetupPresets(props: {
  flow: Flow;
  current: Setup;
  saved: SavedSetups;
  onApply: (setup: Setup) => void;
  onReset: () => void;
}) {
  const { flow, saved } = props;
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const full = saved.list.length >= MAX_PRESETS;
  // This flow's setups first, each group newest first.
  const ordered = [
    ...saved.list.filter((preset) => preset.flow === flow),
    ...saved.list.filter((preset) => preset.flow !== flow),
  ];

  const save = (event: FormEvent) => {
    event.preventDefault();
    const error = saved.commit(addPreset(saved.list, { name, flow, setup: props.current }));
    setMessage(error ?? `Saved "${cleanPresetName(name)}".`);
    if (!error) setName("");
  };

  const apply = (preset: Preset) => {
    setConfirming(null);
    if (preset.flow === flow) {
      props.onApply(preset.setup);
      setMessage(`Applied "${preset.name}".`);
      return;
    }
    saveLastSetup(preset.flow, preset.setup);
    globalThis.location.assign(`/${preset.flow}`);
  };

  const update = (preset: Preset) => {
    setConfirming(null);
    const error = saved.commit(overwritePreset(saved.list, preset.id, props.current));
    setMessage(error ?? `Updated "${preset.name}" with the current setup.`);
  };

  const remove = (preset: Preset) => {
    if (confirming !== preset.id) {
      setConfirming(preset.id);
      return;
    }
    setConfirming(null);
    const error = saved.commit({ presets: removePreset(saved.list, preset.id) });
    setMessage(error ?? `Deleted "${preset.name}".`);
  };

  return (
    <section className="config-group">
      <h3>Saved setups</h3>
      <form className="setup-save" onSubmit={save}>
        <Field
          label="Name"
          htmlFor="setup-name"
          hint={`Kept in this browser only. ${saved.list.length} of ${MAX_PRESETS} saved.`}
        >
          <input
            id="setup-name"
            value={name}
            maxLength={PRESET_NAME_MAX}
            autoComplete="off"
            placeholder="Example: Card only, 3DS redirect"
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </Field>
        <button
          className="button button--secondary"
          type="submit"
          disabled={full || !cleanPresetName(name)}
        >
          Save setup
        </button>
      </form>
      <p className="config-hint" role="status">
        {message}
      </p>
      {ordered.length ? (
        <ul className="setup-list">
          {ordered.map((preset) => {
            const here = preset.flow === flow;
            return (
              <li key={preset.id} className="setup-item">
                <span className="setup-item__text">
                  <strong>{preset.name}</strong>
                  <small>{summary(preset)}</small>
                </span>
                <span className="setup-item__actions">
                  <button
                    className="button button--secondary button--small"
                    type="button"
                    aria-label={`${here ? "Apply" : "Open"} ${preset.name}`}
                    onClick={() => apply(preset)}
                  >
                    {here ? "Apply" : "Open"}
                  </button>
                  {here ? (
                    <button
                      className="button button--quiet button--small"
                      type="button"
                      aria-label={`Update ${preset.name} with the current setup`}
                      onClick={() => update(preset)}
                    >
                      Update
                    </button>
                  ) : null}
                  <button
                    className="button button--danger button--small"
                    type="button"
                    aria-label={
                      confirming === preset.id
                        ? `Confirm: delete ${preset.name}`
                        : `Delete ${preset.name}`
                    }
                    onClick={() => remove(preset)}
                  >
                    {confirming === preset.id ? "Confirm" : "Delete"}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="config-hint">No saved setups yet.</p>
      )}
      <button
        className="button button--quiet button--small setup-reset"
        type="button"
        onClick={() => {
          setConfirming(null);
          props.onReset();
          setMessage("Back to this browser's defaults. Saved setups are kept.");
        }}
      >
        Reset to defaults
      </button>
    </section>
  );
}

/** The scenario bar's quick switch: this flow's saved setups, shown only when there are some. */
export function SetupSwitcher(props: {
  flow: Flow;
  saved: SavedSetups;
  onApply: (setup: Setup) => void;
}) {
  const own = props.saved.list.filter((preset) => preset.flow === props.flow);
  if (!own.length) return null;
  return (
    <select
      className="compact-select setup-switcher"
      aria-label="Apply a saved setup"
      value=""
      onChange={(event) => {
        const preset = own.find((item) => item.id === event.currentTarget.value);
        if (preset) props.onApply(preset.setup);
      }}
    >
      <option value="">Saved setups</option>
      {own.map((preset) => (
        <option key={preset.id} value={preset.id}>
          {preset.name}
        </option>
      ))}
    </select>
  );
}
