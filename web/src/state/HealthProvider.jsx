import { useCallback, useEffect, useState } from "react";
import { health } from "../api/endpoints.js";
import { HealthContext } from "./healthContext.js";

const POLL_MS = 30000;

/** One probe, as the state the provider holds. Never throws: an unreachable API is a state, not an error. */
async function probe() {
  try {
    return { status: "ok", data: await health() };
  } catch (err) {
    return { status: "unreachable", data: null, error: err?.code ?? "API_UNREACHABLE" };
  }
}

/**
 * Polls `GET /health` every 30 s and on demand. `ok` with a probe down is still `ok` (the endpoint answers 200); only
 * a failed request is `unreachable`.
 * @param {{ children: import("react").ReactNode }} props
 */
export default function HealthProvider({ children }) {
  const [state, setState] = useState({ status: "loading", data: null });

  // State is only set from the promise callback (never synchronously in the effect body).
  useEffect(() => {
    let alive = true;
    const tick = () =>
      probe().then((next) => {
        if (alive) setState(next);
      });
    tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const refresh = useCallback(() => probe().then(setState), []);

  return <HealthContext.Provider value={{ ...state, refresh }}>{children}</HealthContext.Provider>;
}
