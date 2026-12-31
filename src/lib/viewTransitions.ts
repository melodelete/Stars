import type { AppViewTransitionDirection } from "./appViewMotion";

// Native View Transitions (document.startViewTransition) are intentionally not
// used: WebKit keeps the captured full-surface snapshot layers alive across
// route/tab changes, which grows the WebContent process by hundreds of MB per
// navigation pass. Use lightweight CSS entrance animations on the live DOM.
const FALLBACK_DURATION_MS = 260;
const fallbackTimers = new Map<string, number>();

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function canUseViewTransitions(): boolean {
  return false;
}

function fallbackClassesForScope(scope: string): string[] {
  switch (scope.trim()) {
    case "app-view-transition-active":
      return ["app-nav-animating"];
    case "app-view-transition-up":
      return ["app-nav-up"];
    case "app-view-transition-down":
      return ["app-nav-down"];
    case "playlist-context-forward":
      return ["playlist-context-fallback-forward"];
    case "playlist-context-backward":
      return ["playlist-context-fallback-backward"];
    default:
      return [];
  }
}

function normalizeFallbackClasses(
  scopeClassName?: string | string[],
): string[] {
  if (!scopeClassName) return [];
  const scopes = Array.isArray(scopeClassName)
    ? scopeClassName
    : [scopeClassName];
  const classes = new Set<string>();
  for (const scope of scopes) {
    for (const className of fallbackClassesForScope(scope)) {
      classes.add(className);
    }
  }
  return [...classes];
}

function playFallbackClasses(classes: string[]): void {
  if (classes.length === 0 || typeof document === "undefined") return;
  if (prefersReducedMotion()) return;
  const root = document.documentElement;
  root.classList.remove(...classes);
  // Restart the CSS animation if the same element is animated again.
  void root.offsetWidth;
  root.classList.add(...classes);
  const key = classes.join(" ");
  const existing = fallbackTimers.get(key);
  if (existing !== undefined) window.clearTimeout(existing);
  const timer = window.setTimeout(() => {
    root.classList.remove(...classes);
    fallbackTimers.delete(key);
  }, FALLBACK_DURATION_MS);
  fallbackTimers.set(key, timer);
}

export async function runViewTransition(
  update: () => void | Promise<void>,
  scopeClassName?: string | string[],
): Promise<void> {
  const classes = normalizeFallbackClasses(scopeClassName);
  await update();
  playFallbackClasses(classes);
}

export function runAppViewTransition(
  update: () => void | Promise<void>,
  direction: AppViewTransitionDirection = null,
): void {
  const fallbackClasses = ["app-nav-animating"];
  if (direction) fallbackClasses.push(`app-nav-${direction}`);
  void (async () => {
    await update();
    playFallbackClasses(fallbackClasses);
  })();
}
