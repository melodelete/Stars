import { convertFileSrc } from "@tauri-apps/api/core";

const artworkUrlCache = new Map<string, string>();

/** Resolve a cached artwork file path to a WebView-loadable asset URL. */
export function artworkFileUrl(
  path: string | null | undefined,
): string | null {
  if (!path) return null;
  let url = artworkUrlCache.get(path);
  if (!url) {
    url = convertFileSrc(path);
    artworkUrlCache.set(path, url);
  }
  return url;
}
