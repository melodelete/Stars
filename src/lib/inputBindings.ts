import type {
  InputBinding,
  InputModifier,
  KeyboardBinding,
  MouseBinding,
  RawKeyboardBindingInput,
} from "../types/inputBindings";

const MODIFIER_ORDER: readonly InputModifier[] = [
  "primary",
  "control",
  "alt",
  "shift",
  "meta",
];
const MODIFIER_KEYS = new Set([
  "alt",
  "altgraph",
  "control",
  "meta",
  "shift",
  "capslock",
]);

export type BindingPlatform = "darwin" | "win32" | "linux";

export function getBindingPlatform(): BindingPlatform {
  if (typeof navigator === "undefined") return "linux";
  const ua = navigator.userAgent;
  if (/Macintosh|MacIntel|MacPPC|Mac68K/.test(ua)) return "darwin";
  if (/Windows/i.test(ua)) return "win32";
  return "linux";
}

function normalizeKey(rawKey: string, code = ""): string {
  const key = rawKey.trim().toLocaleLowerCase();
  if (key === " " || code === "Space" || key === "spacebar") return "space";
  if (key === "esc") return "escape";
  if (key === "arrowup") return "arrowup";
  if (key === "arrowdown") return "arrowdown";
  if (key === "arrowleft") return "arrowleft";
  if (key === "arrowright") return "arrowright";
  return key;
}

export function normalizeRawKeyboardBinding(
  input: RawKeyboardBindingInput,
  platform: BindingPlatform,
): KeyboardBinding | null {
  const key = normalizeKey(input.key, input.code);
  if (!key || MODIFIER_KEYS.has(key)) return null;
  const printableShiftedSymbol =
    input.key.length === 1 && !/[a-z0-9]/i.test(input.key);
  const modifiers: InputModifier[] = [];
  if (platform === "darwin") {
    if (input.metaKey) modifiers.push("primary");
    if (input.ctrlKey) modifiers.push("control");
  } else {
    if (input.ctrlKey) modifiers.push("primary");
    if (input.metaKey) modifiers.push("meta");
  }
  if (input.altKey) modifiers.push("alt");
  if (input.shiftKey && !printableShiftedSymbol) modifiers.push("shift");
  return {
    device: "keyboard",
    key,
    modifiers: MODIFIER_ORDER.filter((modifier) =>
      modifiers.includes(modifier),
    ),
  };
}

export function keyboardEventToRawInput(
  event: KeyboardEvent,
): RawKeyboardBindingInput {
  return {
    device: "keyboard",
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
  };
}

export function mouseEventToBinding(button: number): MouseBinding | null {
  if (button === 3) return { device: "mouse", button: "back" };
  if (button === 4) return { device: "mouse", button: "forward" };
  return null;
}

export function inputBindingsEqual(
  left: InputBinding,
  right: InputBinding,
): boolean {
  if (left.device !== right.device) return false;
  if (left.device === "mouse" && right.device === "mouse") {
    return left.button === right.button;
  }
  if (left.device === "keyboard" && right.device === "keyboard") {
    return (
      left.key === right.key &&
      left.modifiers.length === right.modifiers.length &&
      left.modifiers.every((modifier) => right.modifiers.includes(modifier))
    );
  }
  return false;
}

export function cloneInputBinding(binding: InputBinding): InputBinding {
  if (binding.device === "mouse") return { ...binding };
  return { ...binding, modifiers: [...binding.modifiers] };
}

export function sanitizeInputBinding(value: unknown): InputBinding | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.device === "mouse") {
    return candidate.button === "back" || candidate.button === "forward"
      ? { device: "mouse", button: candidate.button }
      : null;
  }
  if (candidate.device !== "keyboard") return null;
  if (typeof candidate.key !== "string" || !candidate.key.trim()) return null;
  const rawModifiers = Array.isArray(candidate.modifiers)
    ? candidate.modifiers
    : [];
  const modifiers = MODIFIER_ORDER.filter((modifier) =>
    rawModifiers.includes(modifier),
  );
  return {
    device: "keyboard",
    key: normalizeKey(candidate.key),
    modifiers,
  };
}

export function formatInputBinding(
  binding: InputBinding,
  platform: BindingPlatform,
): string {
  if (binding.device === "mouse") {
    return binding.button === "back" ? "Mouse Back" : "Mouse Forward";
  }
  const modifierLabels = binding.modifiers.map((modifier) => {
    if (modifier === "primary") return platform === "darwin" ? "Cmd" : "Ctrl";
    if (modifier === "control") return "Ctrl";
    if (modifier === "alt") return platform === "darwin" ? "Option" : "Alt";
    if (modifier === "shift") return "Shift";
    return platform === "darwin" ? "Cmd" : "Meta";
  });
  const keyLabels: Record<string, string> = {
    space: "Space",
    arrowup: "↑",
    arrowdown: "↓",
    arrowleft: "←",
    arrowright: "→",
    escape: "Esc",
  };
  const keyLabel =
    keyLabels[binding.key] ??
    (binding.key.length === 1
      ? binding.key.toUpperCase()
      : binding.key);
  return [...modifierLabels, keyLabel].join(" + ");
}
