// Session cache for the Lab's eval responses (B2). Unlike `codeCache.js` it holds the in-flight promise as well as
// the resolved data, so two components that mount together on one key share a single request. A rejected entry is
// deleted so a retry refetches. `reloadEval()` clears everything and bumps a generation counter that mounted hooks
// watch, so every mounted resource refetches exactly once.

const entries = new Map(); // key -> { promise, settled, data }
const listeners = new Set();
let generation = 0;

/**
 * The cached or in-flight promise for `key`; `load()` runs only when nothing is cached.
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} load
 * @returns {Promise<T>}
 */
export function loadEval(key, load) {
  const hit = entries.get(key);
  if (hit) return hit.promise;
  const entry = { promise: null, settled: false, data: undefined };
  entry.promise = new Promise((resolve) => resolve(load())).then(
    (data) => {
      if (entries.get(key) === entry) {
        entry.settled = true;
        entry.data = data;
      }
      return data;
    },
    (error) => {
      if (entries.get(key) === entry) entries.delete(key); // errors are never cached
      throw error;
    },
  );
  entries.set(key, entry);
  return entry.promise;
}

/** `{ data }` when `key` has resolved, else undefined (render reads this; it never fetches). */
export function peekEval(key) {
  const entry = entries.get(key);
  return entry?.settled ? { data: entry.data } : undefined;
}

/** "Reload data": forget everything, bump the generation and tell every mounted hook. */
export function reloadEval() {
  entries.clear();
  generation += 1;
  for (const listener of [...listeners]) listener();
}

/** `useSyncExternalStore` pair for the generation counter. */
export const getEvalGeneration = () => generation;
export function subscribeEval(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forget cached data without notifying anyone (tests). */
export function clearEvalCache() {
  entries.clear();
}
