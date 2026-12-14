import { useEffect, useState } from "react";
import { Keyboard, RotateCcw, X } from "lucide-react";
import {
  INPUT_ACTION_DEFINITIONS,
  INPUT_ACTION_GROUPS,
  MAX_BINDINGS_PER_ACTION,
  getInputActionDefinition,
} from "../../constants/keyboardShortcuts";
import {
  findBindingConflict,
  getEffectiveBindingSlots,
  useInputBindingStore,
} from "../../stores/inputBindingStore";
import {
  formatInputBinding,
  getBindingPlatform,
  keyboardEventToRawInput,
  mouseEventToBinding,
  normalizeRawKeyboardBinding,
} from "../../lib/inputBindings";
import type {
  InputActionId,
  InputBinding,
  RawKeyboardBindingInput,
} from "../../types/inputBindings";

interface CaptureTarget {
  actionId: InputActionId;
  slotIndex: number;
}

interface PendingConflict {
  actionId: InputActionId;
  slotIndex: number;
  binding: InputBinding;
  conflictActionId: InputActionId;
}

const MODIFIER_ONLY_KEYS = new Set([
  "Alt",
  "AltGraph",
  "Control",
  "Meta",
  "Shift",
  "CapsLock",
]);

function isModifierOnlyInput(input: RawKeyboardBindingInput): boolean {
  return MODIFIER_ONLY_KEYS.has(input.key);
}

export function KeybindSettings() {
  const overrides = useInputBindingStore((state) => state.overrides);
  const assignBinding = useInputBindingStore((state) => state.assignBinding);
  const clearBinding = useInputBindingStore((state) => state.clearBinding);
  const resetAction = useInputBindingStore((state) => state.resetAction);
  const resetAll = useInputBindingStore((state) => state.resetAll);
  const [captureTarget, setCaptureTarget] = useState<CaptureTarget | null>(
    null,
  );
  const [pendingConflict, setPendingConflict] =
    useState<PendingConflict | null>(null);
  const platform = getBindingPlatform();

  const finishCapture = (binding: InputBinding) => {
    if (!captureTarget) return;
    const latestOverrides = useInputBindingStore.getState().overrides;
    const conflict = findBindingConflict(
      binding,
      captureTarget.actionId,
      captureTarget.slotIndex,
      latestOverrides,
    );
    if (conflict) {
      setPendingConflict({
        actionId: captureTarget.actionId,
        slotIndex: captureTarget.slotIndex,
        binding,
        conflictActionId: conflict.actionId,
      });
      setCaptureTarget(null);
      return;
    }
    assignBinding(captureTarget.actionId, captureTarget.slotIndex, binding);
    setCaptureTarget(null);
  };

  useEffect(() => {
    if (!captureTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        setCaptureTarget(null);
        return;
      }
      const raw = keyboardEventToRawInput(event);
      if (isModifierOnlyInput(raw)) return;
      const binding = normalizeRawKeyboardBinding(raw, platform);
      if (binding) finishCapture(binding);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      const binding = mouseEventToBinding(event.button);
      if (binding) finishCapture(binding);
    };
    const onAuxClick = (event: MouseEvent) => {
      if (event.button === 3 || event.button === 4) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("auxclick", onAuxClick, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("auxclick", onAuxClick, true);
    };
  });

  return (
    <section className="settings-section">
      <div className="settings-section-header settings-kbinds-header">
        <div>
          <h2 className="settings-section-title">Keybinds</h2>
          <p className="settings-section-description">
            Customize keyboard and mouse shortcuts. Click a binding to capture
            a new key; press Esc to cancel.
          </p>
        </div>
        <button
          type="button"
          className="settings-button secondary"
          onClick={() => {
            if (window.confirm("Reset all keybinds to their defaults?")) {
              resetAll();
            }
          }}
        >
          <RotateCcw size={13} /> Reset All
        </button>
      </div>

      <div className="settings-section-content keybind-settings-content">
        {captureTarget && (
          <div className="keybind-capture-banner" role="status">
            <Keyboard size={14} />
            <span>
              Press a key or mouse back/forward button for{" "}
              <strong>
                {getInputActionDefinition(captureTarget.actionId).action}
              </strong>
              . Press Esc to cancel.
            </span>
            <button
              type="button"
              onClick={() => setCaptureTarget(null)}
              aria-label="Cancel key capture"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {INPUT_ACTION_GROUPS.map((group) => (
          <div className="keybind-group" key={group.id}>
            <div className="keybind-group-head">
              <h3>{group.label}</h3>
              <p>{group.description}</p>
            </div>
            <div className="keybind-list">
              {INPUT_ACTION_DEFINITIONS.filter(
                (definition) => definition.group === group.id,
              ).map((definition) => {
                const slots = getEffectiveBindingSlots(
                  definition.id,
                  overrides,
                );
                const isCustomized = overrides[definition.id] !== undefined;
                return (
                  <div className="keybind-row" key={definition.id}>
                    <div className="keybind-copy">
                      <strong>{definition.action}</strong>
                      <span>{definition.description}</span>
                    </div>
                    <div className="keybind-slots">
                      {Array.from({ length: MAX_BINDINGS_PER_ACTION }).map(
                        (_, slotIndex) => {
                          const binding = slots[slotIndex] ?? null;
                          const isCapturing =
                            captureTarget?.actionId === definition.id &&
                            captureTarget.slotIndex === slotIndex;
                          return (
                            <div className="keybind-slot-wrap" key={slotIndex}>
                              <button
                                type="button"
                                className={`keybind-slot${isCapturing ? " is-capturing" : ""}${binding ? "" : " is-empty"}`}
                                onClick={() => {
                                  setPendingConflict(null);
                                  setCaptureTarget({
                                    actionId: definition.id,
                                    slotIndex,
                                  });
                                }}
                              >
                                {isCapturing
                                  ? "Press…"
                                  : binding
                                    ? formatInputBinding(binding, platform)
                                    : "Unbound"}
                              </button>
                              {binding && !isCapturing && (
                                <button
                                  type="button"
                                  className="keybind-slot-clear"
                                  onClick={() =>
                                    clearBinding(definition.id, slotIndex)
                                  }
                                  aria-label={`Clear ${definition.action} binding ${slotIndex + 1}`}
                                  title="Clear binding"
                                >
                                  <X size={11} />
                                </button>
                              )}
                            </div>
                          );
                        },
                      )}
                    </div>
                    <button
                      type="button"
                      className="keybind-reset-action"
                      onClick={() => resetAction(definition.id)}
                      disabled={!isCustomized}
                      title={`Reset ${definition.action}`}
                      aria-label={`Reset ${definition.action}`}
                    >
                      <RotateCcw size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {pendingConflict && (
        <div
          className="modal-overlay"
          role="presentation"
          onClick={() => setPendingConflict(null)}
        >
          <div
            className="modal-content keybind-conflict-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <h2>Shortcut already in use</h2>
            <p>
              <strong>
                {formatInputBinding(pendingConflict.binding, platform)}
              </strong>{" "}
              is assigned to{" "}
              <strong>
                {
                  getInputActionDefinition(pendingConflict.conflictActionId)
                    .action
                }
              </strong>
              . Move it to{" "}
              <strong>
                {getInputActionDefinition(pendingConflict.actionId).action}
              </strong>
              ?
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="settings-button secondary"
                onClick={() => setPendingConflict(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="settings-button primary"
                onClick={() => {
                  assignBinding(
                    pendingConflict.actionId,
                    pendingConflict.slotIndex,
                    pendingConflict.binding,
                  );
                  setPendingConflict(null);
                }}
              >
                Reassign
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
