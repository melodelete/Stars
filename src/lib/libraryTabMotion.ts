import type { LibraryView } from "../store";

export type LibraryTabTransitionDirection = "forward" | "backward" | null;

const LIBRARY_TAB_MOTION_ORDER: LibraryView[] = [
  "tracks",
  "albums",
  "artists",
  "genres",
  "years",
  "folders",
];

export function resolveLibraryTabTransitionDirection(
  sourceMode: LibraryView | null | undefined,
  targetMode: LibraryView | null | undefined,
): LibraryTabTransitionDirection {
  if (!sourceMode || !targetMode || sourceMode === targetMode) return null;
  const sourceIndex = LIBRARY_TAB_MOTION_ORDER.indexOf(sourceMode);
  const targetIndex = LIBRARY_TAB_MOTION_ORDER.indexOf(targetMode);
  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) {
    return null;
  }
  return targetIndex > sourceIndex ? "forward" : "backward";
}

export function getLibraryTabTransitionScopeClasses(
  sourceMode: LibraryView,
  targetMode: LibraryView,
): string[] {
  const scopeClassNames = ["library-tab-transition"];
  const direction = resolveLibraryTabTransitionDirection(
    sourceMode,
    targetMode,
  );
  if (direction) {
    scopeClassNames.push(`library-tab-transition-${direction}`);
  }
  return scopeClassNames;
}
