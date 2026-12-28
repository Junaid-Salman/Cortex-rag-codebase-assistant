import { useAsk } from "../state/useAsk.js";
import { useRepos } from "../state/useRepos.js";
import { ChevronIcon, FolderIcon } from "./icons/index.js";
import styles from "./RepoSwitcher.module.css";

const LOCKED_TIP = "Wait for the answer or stop it";

/**
 * Picks the repo (tag) the Ask screen talks to. A native select keeps keyboard and screen-reader behaviour for free.
 * Locked while an answer is being produced (PR1): switching would orphan the running question.
 */
export default function RepoSwitcher() {
  const { readyRepos, selectedTag, selectTag, staleTag } = useRepos();
  const { isAnswering } = useAsk();
  const empty = readyRepos.length === 0;

  return (
    <div className={styles.wrap} title={isAnswering ? LOCKED_TIP : undefined}>
      <label className={styles.switcher} data-disabled={isAnswering || empty}>
        <FolderIcon size={18} />
        <span className="visually-hidden">Repository</span>
        <select
          className={styles.select}
          value={selectedTag ?? ""}
          disabled={isAnswering || empty}
          onChange={(event) => selectTag(event.target.value)}
        >
          {empty ? <option value="">No repos yet</option> : null}
          {readyRepos.map((repo) => (
            <option key={repo.tag} value={repo.tag} title={repo.tag}>
              {repo.tag}
            </option>
          ))}
        </select>
        <ChevronIcon size={16} />
      </label>
      {staleTag ? <span className={styles.note}>That index no longer exists</span> : null}
    </div>
  );
}
