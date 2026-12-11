"use client";
// Spec: knowledge/components/adyen-digital.md
// Saved checkout setups (ADR-037), in a sheet of their own that the scenario bar opens: first what
// would be saved (the current settings, named for them unless the reader renames them), then the
// saved setups to load, overwrite or delete. They stay in this browser
// (checkout/setup-persistence.ts); one saved on another flow opens that flow with it.
import { formatMinorAmount } from "@suite/ui/client.ts";
import { Field } from "@suite/ui/components.tsx";
import { type FormEvent, useEffect, useState } from "react";
import { flagEmoji, MARKETS } from "../../checkout/flow-helpers.ts";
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
import { Sheet } from "./Sheet.tsx";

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

const countryName = (code: string) => MARKETS.find(([market]) => market === code)?.[1] ?? code;

const hasThreeDSChoice = (flow: Flow) => flow === "sessions" || flow === "advanced";

/** The line the scenario chip shows, for any flow's setup. */
function details(flow: Flow, setup: Setup): string {
  const parts = [setup.locale, formatMinorAmount(setup.amount, setup.currency)];
  if (flowInfo(flow).hasIntegration)
    parts.push(setup.integration === "dropin" ? "Drop-in" : "Components");
  if (hasThreeDSChoice(flow) && !setup.nativeThreeDS) parts.push("3DS redirect");
  return parts.join(" · ");
}

/** A name that says what the setup is, offered until the reader types another. */
function suggestedName(flow: Flow, setup: Setup): string {
  const parts = [countryName(setup.country)];
  if (flowInfo(flow).hasIntegration)
    parts.push(setup.integration === "dropin" ? "Drop-in" : "Components");
  if (hasThreeDSChoice(flow) && !setup.nativeThreeDS) parts.push("3DS redirect");
  return cleanPresetName(parts.join(", "));
}

function SetupLine(props: { flow: Flow; setup: Setup; name?: string; showFlow?: boolean }) {
  const { flow, setup } = props;
  return (
    <span className="setup-line">
      <span className="setup-line__flag" aria-hidden="true">
        {flagEmoji(setup.country)}
      </span>
      <span className="setup-line__text">
        <strong>{props.name ?? countryName(setup.country)}</strong>
        <small>
          {props.showFlow ? `${flowInfo(flow).title} · ` : ""}
          {props.name ? `${countryName(setup.country)} · ` : ""}
          {details(flow, setup)}
        </small>
      </span>
    </span>
  );
}

export function SetupPresets(props: {
  open: boolean;
  onClose: () => void;
  flow: Flow;
  current: Setup;
  saved: SavedSetups;
  onApply: (setup: Setup) => void;
}) {
  const { flow, saved, current } = props;
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const full = saved.list.length >= MAX_PRESETS;
  // This flow's setups first, each group newest first.
  const ordered = [
    ...saved.list.filter((preset) => preset.flow === flow),
    ...saved.list.filter((preset) => preset.flow !== flow),
  ];

  // The name is offered each time the sheet opens, not on every setting change behind it.
  useEffect(() => {
    if (!props.open) return;
    setName(suggestedName(flow, current));
    setMessage("");
    setConfirming(null);
  }, [props.open]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    const error = saved.commit(addPreset(saved.list, { name, flow, setup: current }));
    setMessage(error ?? `Saved as "${cleanPresetName(name)}".`);
  };

  const load = (preset: Preset) => {
    setConfirming(null);
    if (preset.flow !== flow) {
      saveLastSetup(preset.flow, preset.setup);
      globalThis.location.assign(`/${preset.flow}`);
      return;
    }
    props.onApply(preset.setup);
    props.onClose();
  };

  const overwrite = (preset: Preset) => {
    setConfirming(null);
    const error = saved.commit(overwritePreset(saved.list, preset.id, current));
    setMessage(error ?? `"${preset.name}" now holds the current settings.`);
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
    <Sheet
      open={props.open}
      title="Saved setups"
      subtitle="Keep checkout settings and load them again in one click. Saved in this browser only."
      onClose={props.onClose}
      footer={
        <button
          className="button button--primary button--block"
          type="button"
          onClick={props.onClose}
        >
          Done
        </button>
      }
    >
      <section className="config-group">
        <h3>Save the current settings</h3>
        <div className="setup-current">
          <SetupLine flow={flow} setup={current} />
        </div>
        <form className="setup-save" onSubmit={save}>
          <Field label="Name" htmlFor="setup-name">
            <input
              id="setup-name"
              value={name}
              maxLength={PRESET_NAME_MAX}
              autoComplete="off"
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </Field>
          <button
            className="button button--primary"
            type="submit"
            disabled={full || !cleanPresetName(name)}
          >
            Save
          </button>
        </form>
        <p className="config-hint" role="status">
          {message || (full ? `${MAX_PRESETS} setups are saved; delete one to save another.` : "")}
        </p>
      </section>
      <section className="config-group">
        <h3>
          Saved · {saved.list.length} of {MAX_PRESETS}
        </h3>
        {ordered.length ? (
          <ul className="setup-list">
            {ordered.map((preset) => {
              const here = preset.flow === flow;
              const deleting = confirming === preset.id;
              return (
                <li key={preset.id} className="setup-item">
                  <SetupLine
                    flow={preset.flow}
                    setup={preset.setup}
                    name={preset.name}
                    showFlow={!here}
                  />
                  <span className="setup-item__actions">
                    <button
                      className="button button--secondary button--small"
                      type="button"
                      aria-label={`${here ? "Load" : "Open"} ${preset.name}`}
                      onClick={() => load(preset)}
                    >
                      {here ? "Load" : `Open in ${flowInfo(preset.flow).title}`}
                    </button>
                    {here ? (
                      <button
                        className="button button--quiet button--small"
                        type="button"
                        aria-label={`Overwrite ${preset.name} with the current settings`}
                        onClick={() => overwrite(preset)}
                      >
                        Overwrite
                      </button>
                    ) : null}
                    <button
                      className="button button--danger button--small"
                      type="button"
                      aria-label={
                        deleting ? `Confirm: delete ${preset.name}` : `Delete ${preset.name}`
                      }
                      onClick={() => remove(preset)}
                    >
                      {deleting ? "Confirm delete" : "Delete"}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="config-hint">Nothing saved yet.</p>
        )}
      </section>
    </Sheet>
  );
}
