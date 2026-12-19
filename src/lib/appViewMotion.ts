export type AppViewMotionId =
  | "home"
  | "library"
  | "playlists"
  | "stats"
  | "graph"
  | "eq"
  | "settings";

export type AppViewTransitionDirection = "up" | "down" | null;

const APP_VIEW_MOTION_ORDER: AppViewMotionId[] = [
  "home",
  "library",
  "playlists",
  "stats",
  "graph",
  "eq",
  "settings",
];

export function appViewMotionIdFromPath(pathname: string): AppViewMotionId | null {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  switch (normalized) {
    case "/":
      return "home";
    case "/library":
      return "library";
    case "/playlists":
      return "playlists";
    case "/stats":
      return "stats";
    case "/graph":
      return "graph";
    case "/eq":
      return "eq";
    case "/settings":
      return "settings";
    default:
      return null;
  }
}

export function resolveAppViewMotionDirection(
  source: AppViewMotionId | null,
  target: AppViewMotionId | null,
): AppViewTransitionDirection {
  if (!source || !target || source === target) return null;
  const sourceIndex = APP_VIEW_MOTION_ORDER.indexOf(source);
  const targetIndex = APP_VIEW_MOTION_ORDER.indexOf(target);
  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) {
    return null;
  }
  return targetIndex > sourceIndex ? "down" : "up";
}
