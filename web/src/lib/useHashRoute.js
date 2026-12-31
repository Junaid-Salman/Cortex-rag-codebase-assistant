import { useCallback, useMemo, useSyncExternalStore } from "react";
import { parseLabRoute } from "./labData.js";

const ROUTES = ["repos", "ask", "lab"];

function subscribe(callback) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

/** "repos" | "ask" | "lab" for `#/repos`, `#/ask` and `#/lab...` (the rest of a Lab hash is `useLabRoute`'s); null for anything else (the caller picks the default). */
export function parseRoute(hash) {
  const name = String(hash ?? "")
    .replace(/^#\/?/, "")
    .split(/[/?]/)[0];
  return ROUTES.includes(name) ? name : null;
}

/** Hash routing for three screens, no router dependency. Returns the current route (or null) and `navigate(name)`. */
export function useHashRoute() {
  const route = useSyncExternalStore(subscribe, () => parseRoute(window.location.hash));
  const navigate = useCallback((name) => {
    if (ROUTES.includes(name)) window.location.hash = `#/${name}`;
  }, []);
  return [route, navigate];
}

/**
 * The Lab's sub-route (Q42): `#/lab`, `#/lab/retrieval`, `#/lab/answers/<qid>`, `#/lab/review`. Every view change sets
 * the hash, so Back and Forward work; unknown paths are the retrieval view.
 * @returns {{ view: "retrieval" | "answers" | "review", questionId: string | null }}
 */
export function useLabRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return useMemo(() => parseLabRoute(hash), [hash]);
}

/**
 * The Ask screen's hash parameters, parsed strictly. `files` is a flag only as a bare query key (`#/ask?files`, the
 * Repos "Files" action); `file=<path>` is a URL-encoded repo path to open in the viewer (the Lab's "Open in Ask").
 * A path that merely contains the word "files" (`routes/files.js`) is never mistaken for the flag. `tag=<tag>` names
 * the repo the file belongs to; it is only compared with the registered tags, so a length cap and no NUL is enough.
 * @returns {{ files: boolean, file: string | null, tag: string | null }}
 */
export function parseAskParams(hash) {
  const query = String(hash ?? "").split("?")[1] ?? "";
  const params = new URLSearchParams(query);
  const file = params.get("file");
  const tag = params.get("tag");
  return {
    tag: tag && tag.length <= 63 && !tag.includes("\0") ? tag : null,
    files: params.has("files") && params.get("files") === "",
    file: file && file.length <= 1000 && !file.includes("\0") ? file : null,
  };
}
