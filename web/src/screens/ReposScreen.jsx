import { useRef, useState } from "react";
import AttachDialog from "../components/AttachDialog.jsx";
import Button from "../components/Button.jsx";
import CopyText from "../components/CopyText.jsx";
import { PlusIcon } from "../components/icons/index.js";
import IndexForm from "../components/IndexForm.jsx";
import JobPanel from "../components/JobPanel.jsx";
import RepoCard from "../components/RepoCard.jsx";
import StateCard from "../components/StateCard.jsx";
import StatusBanner from "../components/StatusBanner.jsx";
import TypedConfirm from "../components/TypedConfirm.jsx";
import { clearTagCache } from "../lib/codeCache.js";
import { getCopy } from "../lib/errorCopy.js";
import { useAsk } from "../state/useAsk.js";
import { useJobs } from "../state/useJobs.js";
import { useRepos } from "../state/useRepos.js";
import styles from "./ReposScreen.module.css";

/** The repos-load failure banner: Cortex's wording per code, never the API's raw message. */
function LoadError({ error }) {
  const copy = getCopy(error?.code, "default", error);
  return (
    <StatusBanner tone="danger" icon="alert" title={copy.title} role="alert">
      {copy.body ? (
        <p>
          <CopyText text={copy.body} />
        </p>
      ) : null}
    </StatusBanner>
  );
}

/**
 * The Repos screen: the registered indexes (left) and, on the right, the running or last index job plus the form
 * to index a new folder. Everything destructive goes through TypedConfirm.
 */
export default function ReposScreen() {
  const { loaded, repos, error, selectTag, refresh } = useRepos();
  const { isAnswering } = useAsk();
  const jobs = useJobs();
  const [attaching, setAttaching] = useState(false);
  const [prefill, setPrefill] = useState({ key: 0, values: {} });
  const panelRef = useRef(null);
  const folderRef = useRef(null);

  const openAsk = (tag, files) => {
    selectTag(tag);
    window.location.hash = files ? "#/ask?files" : "#/ask";
  };
  const reindex = (values) => setPrefill((p) => ({ key: p.key + 1, values }));
  const viewJob = () => panelRef.current?.scrollIntoView({ block: "start" });

  if (!loaded) return <div className={styles.screen} aria-busy="true" />;

  const twinCopy = jobs.twinError ? getCopy(jobs.twinError.error?.code, "index", jobs.twinError.error) : null;

  return (
    <div className={styles.screen}>
      <section className={styles.list} aria-label="Repositories">
        <header className={styles.heading}>
          <div>
            <h2 className={styles.title}>Your indexed code</h2>
            <p className={styles.subtitle}>Pick one to ask questions about, or index a new folder.</p>
          </div>
          <Button variant="secondary" icon={<PlusIcon size={16} />} onClick={() => setAttaching(true)}>
            Attach existing index
          </Button>
        </header>

        {error && repos.length === 0 ? <LoadError error={error} /> : null}

        {repos.length === 0 && !error ? (
          <StateCard
            title="Point Cortex at a codebase"
            actions={
              <Button icon={<PlusIcon size={16} />} onClick={() => folderRef.current?.focus()}>
                Index your first repo
              </Button>
            }
          >
            Pick a folder on this computer. Cortex reads the code once, then answers questions about it — with the exact
            files and lines.
          </StateCard>
        ) : null}

        {repos.map((repo) => (
          <RepoCard
            key={repo.tag}
            repo={repo}
            job={jobs.job}
            locked={isAnswering}
            onAsk={(tag) => openAsk(tag, false)}
            onFiles={(tag) => openAsk(tag, true)}
            onViewJob={viewJob}
            onReindex={(r) => reindex({ repoPath: r.repoPath, name: r.name, chunker: r.chunker })}
          />
        ))}
      </section>

      <aside className={styles.side}>
        {jobs.twinError ? (
          <StatusBanner tone="danger" icon="alert" title="The text-split baseline didn't start" role="alert">
            <p>{twinCopy.title}</p>
            {twinCopy.body ? (
              <p>
                <CopyText text={twinCopy.body} />
              </p>
            ) : null}
            <Button variant="secondary" onClick={jobs.retryTwin}>
              Try again
            </Button>
          </StatusBanner>
        ) : null}
        <JobPanel
          panelRef={panelRef}
          onRetry={(job) => reindex({ repoPath: job.repoPath, name: job.name, chunker: job.chunker })}
        />
        <IndexForm
          key={prefill.key}
          prefill={prefill.values}
          onViewJob={viewJob}
          onStarted={() => panelRef.current?.scrollIntoView({ block: "start" })}
          folderRef={folderRef}
        />
      </aside>

      {attaching ? (
        <AttachDialog
          onClose={() => setAttaching(false)}
          onAttached={(entry) => {
            if (entry?.tag) clearTagCache(entry.tag); // a new folder: cached file text and `stale` flags are void
            void refresh();
          }}
        />
      ) : null}
      {jobs.twinConfirm ? (
        <TypedConfirm
          title={`Re-index “${jobs.twinConfirm.tag}”?`}
          tag={jobs.twinConfirm.tag}
          confirmLabel="Delete and re-index"
          onCancel={jobs.dismissTwinConfirm}
          onConfirm={jobs.confirmTwin}
        >
          The text-split baseline already exists. This deletes its {jobs.twinConfirm.chunks ?? 0} chunks, then reads the
          folder again.
        </TypedConfirm>
      ) : null}
    </div>
  );
}
