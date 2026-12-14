export type InputModifier = "primary" | "control" | "alt" | "shift" | "meta";

export type InputActionId =
  | "keybinds-open"
  | "ui-scale-increase"
  | "ui-scale-decrease"
  | "ui-scale-reset"
  | "playback-toggle"
  | "seek-forward"
  | "seek-backward"
  | "next-track"
  | "previous-track"
  | "volume-up"
  | "volume-down"
  | "jump-to-now-playing"
  | "focus-search-field"
  | "navigate-back"
  | "navigate-forward"
  | "mute"
  | "shuffle"
  | "repeat";

export interface KeyboardBinding {
  device: "keyboard";
  key: string;
  modifiers: InputModifier[];
}

export interface MouseBinding {
  device: "mouse";
  button: "back" | "forward";
}

export type InputBinding = KeyboardBinding | MouseBinding;

export interface RawKeyboardBindingInput {
  device: "keyboard";
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export interface RawMouseBindingInput {
  device: "mouse";
  button: "back" | "forward";
}

export type RawBindingInput = RawKeyboardBindingInput | RawMouseBindingInput;
