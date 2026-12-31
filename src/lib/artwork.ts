import { convertFileSrc } from "@tauri-apps/api/core";

const artworkUrlCache = new Map<string, string>();
const artworkVariantPathCache = new Map<string, string | null>();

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

function artworkVariantPath(
  path: string | null | undefined,
  suffix: string,
): string | null {
  if (!path) return null;
  const cacheKey = `${suffix}:${path}`;
  let variantPath = artworkVariantPathCache.get(cacheKey);
  if (variantPath !== undefined) return variantPath;
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const dot = path.lastIndexOf(".");
  const stem = dot > separator ? path.slice(0, dot) : "";
  if (!stem || !/-\d+$/.test(stem)) {
    artworkVariantPathCache.set(cacheKey, null);
    return null;
  }
  variantPath = `${stem}-${suffix}${path.slice(dot)}`;
  artworkVariantPathCache.set(cacheKey, variantPath);
  return variantPath;
}

/**
 * Small (160px) sibling thumbnail path for cached artwork. Small UI surfaces
 * (track rows, category mosaics, stats rows) use this so the WebView decodes
 * ~100 KB instead of ~400 KB per cover.
 */
export function artworkThumbPath(
  path: string | null | undefined,
): string | null {
  return artworkVariantPath(path, "t");
}

/** Resolve the small cached thumbnail URL for an artwork path. */
export function artworkThumbFileUrl(
  path: string | null | undefined,
): string | null {
  return artworkFileUrl(artworkThumbPath(path));
}

/** Medium (256px) sibling cover path, used by album/artist cards. */
export function artworkMediumPath(
  path: string | null | undefined,
): string | null {
  return artworkVariantPath(path, "m");
}

/** Resolve the medium cached cover URL for an artwork path. */
export function artworkMediumFileUrl(
  path: string | null | undefined,
): string | null {
  return artworkFileUrl(artworkMediumPath(path));
}
