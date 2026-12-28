import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getEvalGeneration, loadEval, peekEval, subscribeEval } from "../lib/evalCache.js";

/**
 * Several eval resources at once, for lists whose length is only known at run time (one request per answer set).
 * Same rules as `useEvalResource`: cached data is read in render, in-flight requests are shared, `reloadEval()`
 * refetches every key once, and a failed key can be retried on its own. `null` items = idle (nothing is fetched).
 * @template T
 * @param {{ key: string, load: () => Promise<T> }[] | null} items
 * @returns {{ key: string, status: "loading" | "ready" | "error", data: T | undefined, error: Error | undefined, retry: () => void }[]}
 */
export function useEvalResources(items) {
  const generation = useSyncExternalStore(subscribeEval, getEvalGeneration);
  const [attempts, setAttempts] = useState({});
  const [outcomes, setOutcomes] = useState({}); // key -> { id, data?, error? }
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  });

  const list = items ?? [];
  const idOf = (key) => `${key}\u0000${generation}\u0000${attempts[key] ?? 0}`;
  const keys = list.map((item) => item.key).join("|"); // a new list of keys must start its loads

  useEffect(() => {
    let alive = true;
    for (const item of itemsRef.current ?? []) {
      if (peekEval(item.key)) continue;
      const id = `${item.key}\u0000${generation}\u0000${attempts[item.key] ?? 0}`;
      loadEval(item.key, item.load).then(
        (data) => alive && setOutcomes((prev) => ({ ...prev, [item.key]: { id, data } })),
        (error) => alive && setOutcomes((prev) => ({ ...prev, [item.key]: { id, error } })),
      );
    }
    return () => {
      alive = false;
    };
  }, [keys, generation, attempts]);

  return list.map((item) => {
    const retry = () => setAttempts((prev) => ({ ...prev, [item.key]: (prev[item.key] ?? 0) + 1 }));
    const cached = peekEval(item.key);
    if (cached) return { key: item.key, status: "ready", data: cached.data, error: undefined, retry };
    const outcome = outcomes[item.key];
    if (outcome?.id === idOf(item.key) && outcome.error) {
      return { key: item.key, status: "error", data: undefined, error: outcome.error, retry };
    }
    return { key: item.key, status: "loading", data: undefined, error: undefined, retry };
  });
}
