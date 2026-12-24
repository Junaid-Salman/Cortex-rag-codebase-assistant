/**
 * Chat history in `localStorage`, per tag (Q17): the last 20 completed exchanges, no in-flight answer.
 * Sources are stored without their `text` (the full chunk, untruncated for hybrid retrieval) and keep `preview`, so a
 * few answers cannot fill the ~5 MB quota. Nothing here throws: a full or unavailable storage just skips the save.
 */

export const MAX_EXCHANGES = 20;
const PREFIX = "cortex.history.";
const keyFor = (tag) => `${PREFIX}${tag}`;

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // access itself can throw when storage is blocked
  }
};

/** Copy sources without the heavy `text` field. */
export function stripSources(sources) {
  if (!Array.isArray(sources)) return [];
  return sources.map((source) => {
    const copy = { ...source };
    delete copy.text;
    return copy;
  });
}

function readList(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const isQuotaError = (err) =>
  Boolean(err) && (err.name === "QuotaExceededError" || err.code === 22 || err.code === 1014);

/** Completed exchanges for a tag, oldest first. */
export function loadHistory(tag, storage = defaultStorage()) {
  if (!storage) return [];
  return readList(storage, keyFor(tag));
}

/** Remove one tag's history ("Clear chat"). */
export function clearHistory(tag, storage = defaultStorage()) {
  try {
    storage?.removeItem(keyFor(tag));
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

/**
 * Append a completed exchange (`{ at, question, answer, sources, ... }`, `at` = epoch ms) and keep the last 20.
 * On a quota error the oldest stored exchange, across all tags, is dropped and the save retried.
 * @returns {{ list: object[], saved: boolean }} the tag's list as it now stands in memory, and whether it was stored
 */
export function appendExchange(tag, exchange, storage = defaultStorage()) {
  const entry = { ...exchange, sources: stripSources(exchange.sources) };
  const previous = storage ? loadHistory(tag, storage) : [];
  let list = [...previous, entry].slice(-MAX_EXCHANGES);
  if (!storage) return { list, saved: false };

  const key = keyFor(tag);
  for (;;) {
    try {
      storage.setItem(key, JSON.stringify(list));
      return { list, saved: true };
    } catch (err) {
      if (!isQuotaError(err)) return { list, saved: false };
      // Oldest exchange among the other tags' stored lists and this tag's older entries (never the new one).
      let oldest = null; // { at, key, index }
      const consider = (at, k, index) => {
        if (oldest === null || (at ?? 0) < oldest.at) oldest = { at: at ?? 0, key: k, index };
      };
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (!k || !k.startsWith(PREFIX) || k === key) continue;
        readList(storage, k).forEach((e, index) => consider(e?.at, k, index));
      }
      list.slice(0, -1).forEach((e, index) => consider(e?.at, key, index));
      if (oldest === null) return { list, saved: false };
      if (oldest.key === key) {
        list = list.filter((_, index) => index !== oldest.index);
      } else {
        const other = readList(storage, oldest.key).filter((_, index) => index !== oldest.index);
        try {
          if (other.length === 0) storage.removeItem(oldest.key);
          else storage.setItem(oldest.key, JSON.stringify(other));
        } catch {
          return { list, saved: false };
        }
      }
    }
  }
}
