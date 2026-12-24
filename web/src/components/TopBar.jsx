import { repoMeta } from "../lib/format.js";
import { useRepos } from "../state/useRepos.js";
import HealthPill from "./HealthPill.jsx";
import RepoSwitcher from "./RepoSwitcher.jsx";
import styles from "./TopBar.module.css";

const STATE_LABEL = { ready: "Ready", indexing: "Indexing", partial: "Partial" };

/** Top bar: on Ask the repo switcher, state pill and counts; on Repos the page title; the health pill on both. */
export default function TopBar({ route }) {
  const { selectedRepo } = useRepos();
  return (
    <header className={styles.bar}>
      {route === "ask" ? (
        <>
          <RepoSwitcher />
          {selectedRepo ? (
            <>
              <span className={styles.pill} data-state={selectedRepo.state}>
                <span className={styles.dot} aria-hidden="true" />
                {STATE_LABEL[selectedRepo.state] ?? selectedRepo.state}
              </span>
              <span className={styles.meta}>{repoMeta(selectedRepo)}</span>
            </>
          ) : null}
        </>
      ) : (
        <h1 className={styles.title}>Repositories</h1>
      )}
      <div className={styles.spacer} />
      <HealthPill />
    </header>
  );
}
