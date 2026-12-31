import { useEffect, useState } from "react";

/**
 * Uses the small cached artwork thumbnail when available and transparently
 * falls back to the full-size (320px) cached artwork if the thumbnail is
 * missing or fails to load.
 */
export function useArtworkImageSrc(
  fullSrc: string | null | undefined,
  thumbSrc: string | null | undefined,
): { src: string | undefined; onError: (() => void) | undefined } {
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setThumbFailed(false);
  }, [fullSrc, thumbSrc]);

  const useThumb = Boolean(thumbSrc && !thumbFailed);
  return {
    src: (useThumb ? thumbSrc : fullSrc) ?? undefined,
    onError: useThumb ? () => setThumbFailed(true) : undefined,
  };
}
