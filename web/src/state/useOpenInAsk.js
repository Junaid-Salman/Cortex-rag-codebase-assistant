import { useRepos } from "./useRepos.js";
import { useAsk } from "./useAsk.js";

/** The tooltips of the disabled states (Q41, PR1). */
export const ASK_LINK_TIPS = {
  indexing: "Ask works once the index is ready",
  busy: "Wait for the answer or stop it",
  ready: "Lines may have moved since this run",
};

/**
 * Whether the Lab can offer "Open in Ask" for a tag: `hidden` unless it is registered with a folder, `indexing` while
 * it is not ready (an index job or a partial index), `busy` while an answer runs on another tag (PR1: the repo
 * cannot switch mid-answer), else `ready`. `open()` selects the tag; the caller's link sets the hash.
 * @param {string | null | undefined} tag
 * @returns {{ status: "hidden" | "indexing" | "busy" | "ready", tag: string | null, open: () => void }}
 */
export function useOpenInAsk(tag) {
  const { repos, selectTag } = useRepos();
  const { isAnswering, state } = useAsk();
  const repo = tag ? repos.find((r) => r.tag === tag) : null;
  let status = "ready";
  if (!repo || !repo.registered || !repo.repoPath) status = "hidden";
  else if (repo.state !== "ready") status = "indexing";
  else if (isAnswering && state.tag !== tag) status = "busy";
  return { status, tag: tag ?? null, open: () => selectTag(tag) };
}
