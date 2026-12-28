// Whole files are fetched once per tag+path for the session (the API returns whole files, fact 8); errors are not
// cached so a retry can succeed. Symbols (clickable function names) are cached the same way.
export const fileCache = new Map();
export const symbolCache = new Map();

/** Forget cached files and symbols (tests, and a manual refresh later). */
export function clearCodeCache() {
  fileCache.clear();
  symbolCache.clear();
}

/**
 * Forget everything cached for one tag (files and symbols): after a re-index or a folder replace the cached text,
 * `stale` flag and function list describe the old index. Other tags are untouched.
 */
export function clearTagCache(tag) {
  const prefix = `${tag}\u0000`;
  for (const cache of [fileCache, symbolCache]) {
    for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
  }
}

/** Clamp a requested range into the file (a pure display rule). Returns [start, end] or null. */
export function clampRange(start, end, total) {
  if (!Number.isInteger(start) || total < 1) return null;
  const a = Math.min(Math.max(start, 1), total);
  const b = Math.min(Math.max(Number.isInteger(end) ? end : start, a), total);
  return [a, b];
}
