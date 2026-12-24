import { useCallback, useEffect, useState } from "react";
import { listRepos } from "../api/endpoints.js";
import { ReposContext } from "./reposContext.js";

const SELECTED_KEY = "cortex.selectedTag";
const POLL_MS = 30000;

const readStored = () => {
  try {
    return globalThis.localStorage?.getItem(SELECTED_KEY) ?? null;
  } catch {
    return null;
  }
};

async function load() {
  try {
    return { loaded: true, repos: (await listRepos()).repos ?? [], error: null };
  } catch (err) {
    return { loaded: true, error: err };
  }
}

/**
 * The registered repos (`GET /repos`) and the selected tag (kept in `localStorage`). Refreshes on window focus and,
 * while `pollWhileVisible` is true (the Repos screen is showing), every 30 s; `refresh()` is for job `end` events.
 * A stored tag that no longer exists falls back to the first ready tag and sets `staleTag` for a one-line notice.
 * @param {{ children: import("react").ReactNode, pollWhileVisible?: boolean }} props
 */
export default function ReposProvider({ children, pollWhileVisible = false }) {
  const [data, setData] = useState({ loaded: false, repos: [], error: null });
  const [storedTag, setStoredTag] = useState(readStored);

  const refresh = useCallback(() => load().then((next) => setData((prev) => ({ ...prev, ...next }))), []);

  useEffect(() => {
    let alive = true;
    const tick = () =>
      load().then((next) => {
        if (alive) setData((prev) => ({ ...prev, ...next }));
      });
    tick();
    window.addEventListener("focus", tick);
    const timer = pollWhileVisible ? setInterval(tick, POLL_MS) : null;
    return () => {
      alive = false;
      window.removeEventListener("focus", tick);
      if (timer) clearInterval(timer);
    };
  }, [pollWhileVisible]);

  const selectTag = useCallback((tag) => {
    setStoredTag(tag);
    try {
      globalThis.localStorage?.setItem(SELECTED_KEY, tag);
    } catch {
      // Storage blocked: the choice just lasts for this session.
    }
  }, []);

  const ready = data.repos.filter((repo) => repo.state === "ready");
  const known = data.repos.find((repo) => repo.tag === storedTag);
  const selected = known && known.state === "ready" ? known : (ready[0] ?? null);
  const staleTag = data.loaded && storedTag && !known ? storedTag : null;

  const value = {
    ...data,
    readyRepos: ready,
    selectedTag: selected?.tag ?? null,
    selectedRepo: selected,
    staleTag,
    selectTag,
    refresh,
  };
  return <ReposContext.Provider value={value}>{children}</ReposContext.Provider>;
}
