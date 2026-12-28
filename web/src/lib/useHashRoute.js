import { useCallback, useSyncExternalStore } from "react";

const ROUTES = ["repos", "ask"];

function subscribe(callback) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

/** "repos" | "ask" for `#/repos` and `#/ask`; null for anything else (the caller picks the default). */
export function parseRoute(hash) {
  const name = String(hash ?? "")
    .replace(/^#\/?/, "")
    .split(/[/?]/)[0];
  return ROUTES.includes(name) ? name : null;
}

/** Hash routing for two screens, no router dependency. Returns the current route (or null) and `navigate(name)`. */
export function useHashRoute() {
  const route = useSyncExternalStore(subscribe, () => parseRoute(window.location.hash));
  const navigate = useCallback((name) => {
    if (ROUTES.includes(name)) window.location.hash = `#/${name}`;
  }, []);
  return [route, navigate];
}
