import { useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNavigate } from "react-router-dom";
import { useAnimatedAppNavigate } from "./useAnimatedAppNavigate";
import {
  INPUT_ACTION_DEFINITIONS,
  SEEK_STEP_SECONDS,
  VOLUME_STEP,
} from "../constants/keyboardShortcuts";
import {
  getBindingPlatform,
  inputBindingsEqual,
  keyboardEventToRawInput,
  mouseEventToBinding,
  normalizeRawKeyboardBinding,
} from "../lib/inputBindings";
import {
  getEffectiveBindingSlots,
  useInputBindingStore,
} from "../stores/inputBindingStore";
import {
  MAX_UI_SCALE_PERCENT,
  MIN_UI_SCALE_PERCENT,
  UI_SCALE_STEP_PERCENT,
  useThemeStore,
} from "../stores/themeStore";
import { useFullscreenStore } from "../stores/useFullscreenStore";
import { useAudioStore } from "../stores/useAudioStore";
import { useStore } from "../store";
import type { InputActionId, InputBinding } from "../types/inputBindings";

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

let lastMutedVolume = 1;

function isShortcutBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return (
    tagName === "input" ||
    tagName === "textarea" ||
    tagName === "select" ||
    target.isContentEditable
  );
}

function isVisibleShortcutInput(input: HTMLInputElement): boolean {
  if (input.disabled || input.readOnly || !input.isConnected) return false;
  if (input.type !== "text" && input.type !== "search") return false;
  const style = window.getComputedStyle(input);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return input.offsetParent !== null || style.position === "fixed";
}

function focusShortcutSearchInput(): void {
  const input = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      'input[data-shortcut-search="true"]',
    ),
  ).find(isVisibleShortcutInput);
  if (!input) return;
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function resolveKeyboardAction(event: KeyboardEvent): InputActionId | null {
  const binding = normalizeRawKeyboardBinding(
    keyboardEventToRawInput(event),
    getBindingPlatform(),
  );
  if (!binding) return null;
  return resolveBindingAction(binding);
}

function resolveBindingAction(binding: InputBinding): InputActionId | null {
  const overrides = useInputBindingStore.getState().overrides;
  for (const definition of INPUT_ACTION_DEFINITIONS) {
    const slots = getEffectiveBindingSlots(definition.id, overrides);
    if (
      slots.some(
        (candidate) => candidate && inputBindingsEqual(candidate, binding),
      )
    ) {
      return definition.id;
    }
  }
  return null;
}

function pauseAudio(): void {
  useAudioStore.getState().setPlaying(false);
  void invoke("audio_pause").catch((error: unknown) => {
    console.error("Could not pause audio", error);
    useAudioStore.getState().setPlaying(true);
  });
}

async function playPath(path: string): Promise<void> {
  await invoke("audio_play_track", { path, startPos: 0 });
  useAudioStore.getState().setPlaying(true);
}

async function resumeAudio(): Promise<void> {
  await invoke("audio_resume");
  useAudioStore.getState().setPlaying(true);
}

async function playFromStart(path: string): Promise<void> {
  await playPath(path);
}

export function useKeyboardShortcuts(): void {
  const navigate = useNavigate();
  const animatedNavigate = useAnimatedAppNavigate();

  const dispatchAction = useCallback(
    (actionId: InputActionId) => {
      const audio = useAudioStore.getState();
      const theme = useThemeStore.getState();
      const track = audio.state.track;
      const play = async (path: string) => {
        try {
          await playPath(path);
        } catch (error) {
          console.error("Failed to play track:", error);
        }
      };
      const seekBy = (delta: number) => {
        const position = clamp(
          audio.state.position + delta,
          0,
          audio.state.duration > 0 ? audio.state.duration : Infinity,
        );
        audio.setPosition(position);
        void invoke("audio_seek", { position }).catch((error: unknown) =>
          console.error("Could not seek audio", error),
        );
      };
      const playNext = () => {
        const next = audio.nextTrack();
        if (next) void play(next.path);
      };
      const playPrevious = () => {
        const previous = audio.previousTrack();
        if (previous) void play(previous.path);
      };
      const setVolume = (volume: number) => {
        if (audio.outputMode === "bitperfect") return;
        const next = clamp(volume, 0, 1);
        audio.setVolume(next);
        void invoke("audio_set_volume", { volume: next }).catch(
          (error: unknown) => console.error("Could not set volume", error),
        );
      };

      switch (actionId) {
        case "keybinds-open":
          animatedNavigate("/settings?section=keybinds");
          return;
        case "ui-scale-increase":
          theme.setUiScalePercent(
            clamp(
              theme.uiScalePercent + UI_SCALE_STEP_PERCENT,
              MIN_UI_SCALE_PERCENT,
              MAX_UI_SCALE_PERCENT,
            ),
          );
          return;
        case "ui-scale-decrease":
          theme.setUiScalePercent(
            clamp(
              theme.uiScalePercent - UI_SCALE_STEP_PERCENT,
              MIN_UI_SCALE_PERCENT,
              MAX_UI_SCALE_PERCENT,
            ),
          );
          return;
        case "ui-scale-reset":
          theme.resetUiScale();
          return;
        case "playback-toggle": {
          if (audio.state.playing) {
            pauseAudio();
          } else if (track) {
            const canResume =
              audio.state.position > 0.1 &&
              (audio.state.duration <= 0 ||
                audio.state.position < audio.state.duration - 0.25);
            if (canResume) {
              void resumeAudio().catch((error: unknown) => {
                console.error("Could not resume audio", error);
                void playFromStart(track.path).catch(() => undefined);
              });
            } else {
              void play(track.path);
            }
          }
          return;
        }
        case "seek-forward":
          seekBy(SEEK_STEP_SECONDS);
          return;
        case "seek-backward":
          seekBy(-SEEK_STEP_SECONDS);
          return;
        case "next-track":
          playNext();
          return;
        case "previous-track":
          playPrevious();
          return;
        case "volume-up":
          setVolume(audio.state.volume + VOLUME_STEP);
          return;
        case "volume-down":
          setVolume(audio.state.volume - VOLUME_STEP);
          return;
        case "jump-to-now-playing":
          useFullscreenStore.getState().setOpen(true);
          return;
        case "mute":
          if (audio.outputMode === "bitperfect") return;
          if (audio.state.volume > 0) {
            lastMutedVolume = audio.state.volume;
            setVolume(0);
          } else {
            setVolume(lastMutedVolume > 0 ? lastMutedVolume : 1);
          }
          return;
        case "shuffle":
          audio.toggleShuffle();
          return;
        case "repeat":
          audio.cycleRepeat();
          return;
        case "focus-search-field":
          focusShortcutSearchInput();
          return;
        case "navigate-back": {
          const library = useStore.getState();
          const pathname = window.location.pathname;
          if (
            pathname === "/library" &&
            (library.isBrowsingAlbum || library.selectedArtist)
          ) {
            library.setIsBrowsingAlbum(false);
            library.setSelectedArtist(null);
            return;
          }
          if (
            pathname === "/playlists" &&
            new URLSearchParams(window.location.search).has("playlist")
          ) {
            animatedNavigate("/playlists");
            return;
          }
          navigate(-1);
          return;
        }
        case "navigate-forward":
          navigate(1);
          return;
      }
    },
    [navigate],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (isShortcutBlockedTarget(event.target)) return;
      const actionId = resolveKeyboardAction(event);
      if (!actionId) return;
      const definition = INPUT_ACTION_DEFINITIONS.find(
        (candidate) => candidate.id === actionId,
      );
      if (event.repeat && !definition?.allowRepeat) return;
      event.preventDefault();
      event.stopPropagation();
      dispatchAction(actionId);
    };

    const onMouseDown = (event: MouseEvent) => {
      if (isShortcutBlockedTarget(event.target)) return;
      const binding = mouseEventToBinding(event.button);
      if (!binding) return;
      const actionId = resolveBindingAction(binding);
      if (!actionId) return;
      event.preventDefault();
      dispatchAction(actionId);
    };

    const onAuxClick = (event: MouseEvent) => {
      if (event.button === 3 || event.button === 4) {
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("auxclick", onAuxClick);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("auxclick", onAuxClick);
    };
  }, [dispatchAction]);
}
