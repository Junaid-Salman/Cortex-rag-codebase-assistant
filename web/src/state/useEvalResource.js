import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getEvalGeneration, loadEval, peekEval, subscribeEval } from "../lib/evalCache.js";

/**
 * Fetch one eval resource once per session and show loading / data / error. Resolved data is read from the cache in
 * render; the effect only starts a load that is not cached (and shares an in-flight one), and sets state in promise
 * callbacks. `reloadEval()` changes the generation, so the effect runs again for every mounted key. `key` null = idle.
 * @template T
 * @param {string | null} key
 * @param {() => Promise<T>} load
 * @returns {{ status: "idle" | "loading" | "ready" | "error", data: T | undefined, error: Error | undefined, retry: () => void }}
 */
export function useEvalResource(key, load) {
  const generation = useSyncExternalStore(subscribeEval, getEvalGeneration);
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState({ id: null });
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const id = key === null ? null : `${key}\u0000${generation}\u0000${attempt}`;

  useEffect(() => {
    if (id === null || peekEval(key)) return undefined;
    let alive = true;
    loadEval(key, () => loadRef.current()).then(
      (data) => alive && setOutcome({ id, data }),
      (error) => alive && setOutcome({ id, error }),
    );
    return () => {
      alive = false;
    };
  }, [id, key]);

  const retry = () => setAttempt((n) => n + 1);
  if (key === null) return { status: "idle", data: undefined, error: undefined, retry };
  const cached = peekEval(key);
  if (cached) return { status: "ready", data: cached.data, error: undefined, retry };
  if (outcome.id === id && outcome.error) return { status: "error", data: undefined, error: outcome.error, retry };
  return { status: "loading", data: undefined, error: undefined, retry };
}
