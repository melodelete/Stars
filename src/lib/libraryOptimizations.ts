import {
  normalizePersistedBoolean,
  usePersistedUiState,
} from "./persistedUiState";

export const LIBRARY_PRELOAD_ARTWORK_KEY = "stars-library-preload-artwork-v1";
export const LIBRARY_KEEP_SECTIONS_KEY = "stars-library-keep-sections-v1";

/**
 * Memory-for-speed Library preferences.
 * Both default to on and persist locally so Settings and Library stay in sync.
 */
export function useLibraryOptimizationPreferences() {
  const [preloadArtwork, setPreloadArtwork] = usePersistedUiState(
    LIBRARY_PRELOAD_ARTWORK_KEY,
    true,
    (value) => normalizePersistedBoolean(value, true),
  );
  const [keepSectionsLoaded, setKeepSectionsLoaded] = usePersistedUiState(
    LIBRARY_KEEP_SECTIONS_KEY,
    true,
    (value) => normalizePersistedBoolean(value, true),
  );
  return {
    preloadArtwork,
    setPreloadArtwork,
    keepSectionsLoaded,
    setKeepSectionsLoaded,
  };
}
