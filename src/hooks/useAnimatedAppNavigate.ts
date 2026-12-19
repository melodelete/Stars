import { useCallback } from "react";
import { flushSync } from "react-dom";
import {
  useLocation,
  useNavigate,
  type NavigateOptions,
  type To,
} from "react-router-dom";
import {
  appViewMotionIdFromPath,
  resolveAppViewMotionDirection,
} from "../lib/appViewMotion";
import { runAppViewTransition } from "../lib/viewTransitions";

function pathnameFromTo(to: To, currentPathname: string): string {
  if (typeof to === "string") return to.split(/[?#]/)[0] || "/";
  if (typeof to === "object" && "pathname" in to && to.pathname) {
    return to.pathname;
  }
  return currentPathname;
}

export function useAnimatedAppNavigate() {
  const location = useLocation();
  const navigate = useNavigate();

  return useCallback(
    (to: To, options?: NavigateOptions) => {
      const from = appViewMotionIdFromPath(location.pathname);
      const targetPath = pathnameFromTo(to, location.pathname);
      const target = appViewMotionIdFromPath(targetPath);
      if (!from || !target || from === target) {
        navigate(to, options);
        return;
      }
      const direction = resolveAppViewMotionDirection(from, target);
      runAppViewTransition(() => {
        flushSync(() => navigate(to, options));
      }, direction);
    },
    [location.pathname, navigate],
  );
}
