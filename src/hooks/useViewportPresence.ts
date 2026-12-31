import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Tracks whether an element is near the viewport so media can be unmounted
 * once it scrolls out of view instead of keeping decoded bitmaps alive.
 */
export function useViewportPresence<T extends Element>(
  rootMargin = 240,
): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [present, setPresent] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setPresent(true);
      return;
    }

    const viewportHeight =
      window.innerHeight || document.documentElement.clientHeight;
    const viewportWidth =
      window.innerWidth || document.documentElement.clientWidth;
    const rect = element.getBoundingClientRect();
    setPresent(
      rect.bottom >= -rootMargin &&
        rect.top <= viewportHeight + rootMargin &&
        rect.right >= -rootMargin &&
        rect.left <= viewportWidth + rootMargin,
    );

    const observer = new IntersectionObserver(
      ([entry]) => setPresent(entry.isIntersecting),
      { rootMargin: `${rootMargin}px` },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [rootMargin]);

  return [ref, present];
}
