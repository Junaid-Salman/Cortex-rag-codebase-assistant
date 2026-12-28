import { formatDate, shortenPath } from "../lib/format.js";
import { jobSteps } from "../lib/jobStages.js";
import Badge from "./Badge.jsx";
import Button from "./Button.jsx";
import Card from "./Card.jsx";
import { AlertIcon, ChatIcon, FileIcon, FolderIcon, RefreshIcon } from "./icons/index.js";
import styles from "./RepoCard.module.css";

const STATE = { ready: "Ready", indexing: "Indexing", partial: "Partial" };
const LOCKED_TIP = "Wait for the answer or stop it";

/** Plain-words versions of the API's warning codes. */
const WARNING_COPY = {
  ORPHAN_JOB: "An index process from an earlier run is still alive. Stop it and restart the API.",
  PARTIAL_INDEX: "The last job was cancelled — re-index to finish it",
  COUNTS_UNAVAILABLE: "The counts couldn't be read right now.",
};

/**
 * One registered index. Ask and Files are locked while an answer is being produced (PR1): the wrapper carries the
 * tooltip because browsers do not show titles on disabled buttons.
 * @param {{ repo: object, job: object | null, locked: boolean, onAsk: (tag: string) => void, onFiles: (tag: string) => void,
 *   onViewJob: () => void, onReindex: (repo: object) => void }} props
 */
export default function RepoCard({ repo, job, locked, onAsk, onFiles, onViewJob, onReindex }) {
  const naive = repo.chunker === "naive";
  const indexing = repo.state === "indexing";
  const meta = [];
  if (Number.isFinite(repo.chunks)) meta.push(`${repo.chunks.toLocaleString("en-US")} chunks`);
  if (naive) meta.push("no graph (naive baseline)");
  else if (Number.isFinite(repo.graphRows)) meta.push(`${repo.graphRows.toLocaleString("en-US")} graph rows`);
  if (!naive) meta.push("AST + graph");
  const when = formatDate(repo.indexedAt);
  if (when) meta.push(`indexed ${when}`);
  else if (repo.attached) meta.push("attached");

  const progress = indexing && job && job.tag === repo.tag ? jobSteps(job) : null;

  return (
    <Card as="article" className={styles.card} aria-label={`Repository ${repo.tag}`}>
      <span className={styles.tile} aria-hidden="true">
        <FolderIcon size={22} />
      </span>
      <div className={styles.info}>
        <div className={styles.nameRow}>
          <h3 className={styles.name} title={repo.tag}>
            {repo.tag}
          </h3>
          <span className={styles.pill} data-state={repo.state}>
            <span className={styles.dot} aria-hidden="true" />
            {STATE[repo.state] ?? repo.state}
          </span>
          {repo.protected ? <Badge>evaluation index</Badge> : null}
        </div>
        <p className={styles.path} title={repo.repoPath}>
          {shortenPath(repo.repoPath)}
        </p>
        <p className={styles.meta}>{meta.join(" · ")}</p>
        {progress ? (
          <div className={styles.progress}>
            <div
              className={styles.bar}
              role="progressbar"
              aria-label={`Indexing ${repo.tag}`}
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
              aria-valuetext={progress.label}
            >
              <span className={styles.fill} style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            <span className={styles.meta}>{progress.label}</span>
          </div>
        ) : null}
        {(repo.warnings ?? []).map((code) => (
          <p key={code} className={styles.warning}>
            <AlertIcon size={14} />
            {WARNING_COPY[code] ?? code}
          </p>
        ))}
      </div>
      <div className={styles.actions}>
        {indexing ? (
          <Button variant="secondary" onClick={onViewJob}>
            View job
          </Button>
        ) : null}
        {repo.state === "partial" && !repo.protected ? (
          <Button variant="secondary" icon={<RefreshIcon size={16} />} onClick={() => onReindex(repo)}>
            Re-index
          </Button>
        ) : null}
        {repo.state === "ready" ? (
          <>
            <span title={locked ? LOCKED_TIP : undefined}>
              <Button
                variant="secondary"
                icon={<FileIcon size={16} />}
                disabled={locked}
                onClick={() => onFiles(repo.tag)}
              >
                Files
              </Button>
            </span>
            <span title={locked ? LOCKED_TIP : undefined}>
              <Button icon={<ChatIcon size={16} />} disabled={locked} onClick={() => onAsk(repo.tag)}>
                Ask
              </Button>
            </span>
          </>
        ) : null}
      </div>
    </Card>
  );
}
