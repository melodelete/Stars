const LEGACY_PREFIX = "astra-";
const CURRENT_PREFIX = "stars-";

if (typeof window !== "undefined") {
  try {
    const storage = window.localStorage;
    const legacyKeys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(LEGACY_PREFIX)) legacyKeys.push(key);
    }
    for (const legacyKey of legacyKeys) {
      const currentKey = `${CURRENT_PREFIX}${legacyKey.slice(LEGACY_PREFIX.length)}`;
      const value = storage.getItem(legacyKey);
      if (value !== null && storage.getItem(currentKey) === null) {
        storage.setItem(currentKey, value);
      }
      storage.removeItem(legacyKey);
    }
  } catch {
    // Ignore storage being unavailable.
  }
}
