import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export function loadPersistedUiState<T>(
  key: string,
  fallback: T,
  normalize: (value: unknown) => T,
): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return normalize(JSON.parse(raw));
  } catch {
    return fallback;
  }
}

export function savePersistedUiState(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Keep the in-memory preference when storage is unavailable.
  }
}

export function normalizePersistedBoolean(
  value: unknown,
  fallback: boolean,
): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function normalizePersistedEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && allowed.includes(value as T)
    ? (value as T)
    : fallback;
}

export function isPersistedRecord(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function usePersistedUiState<T>(
  key: string,
  fallback: T,
  normalize: (value: unknown) => T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    loadPersistedUiState(key, fallback, normalize),
  );
  useEffect(() => {
    savePersistedUiState(key, value);
  }, [key, value]);
  return [value, setValue];
}
