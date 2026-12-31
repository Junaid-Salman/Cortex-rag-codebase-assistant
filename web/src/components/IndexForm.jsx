import { useState } from "react";
import { describeIndexError, validateIndexForm } from "../lib/errorCopy.js";
import { useJobs } from "../state/useJobs.js";
import Button from "./Button.jsx";
import CopyText from "./CopyText.jsx";
import Card from "./Card.jsx";
import Field from "./Field.jsx";
import { PlusIcon } from "./icons/index.js";
import Segmented from "./Segmented.jsx";
import StatusBanner from "./StatusBanner.jsx";
import TypedConfirm from "./TypedConfirm.jsx";
import styles from "./IndexForm.module.css";

const OPTIONS = [
  { value: "ast", label: "Smart (AST + graph)" },
  { value: "naive", label: "Simple text split" },
];

/**
 * "Index a new folder". Starting a job never sends `replace`; only the typed confirmation for an existing tag does,
 * and it sends exactly that tag. Remount with a new `key` to prefill (Re-index, Try again).
 * @param {{ prefill?: { repoPath?: string, name?: string, chunker?: "ast" | "naive" }, onViewJob?: () => void, onStarted?: () => void,
 *   folderRef?: import("react").Ref<HTMLInputElement> }} props
 */
export default function IndexForm({ prefill = {}, onViewJob, onStarted, folderRef }) {
  const { startJob } = useJobs();
  const [folder, setFolder] = useState(prefill.repoPath ?? "");
  const [name, setName] = useState(prefill.name ?? "");
  const [chunker, setChunker] = useState(prefill.chunker ?? "ast");
  const [twin, setTwin] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null); // describeIndexError result
  const [confirm, setConfirm] = useState(null); // { tag, chunks, graphRows, jobId? }

  const errors = validateIndexForm({ folder, name });
  const shown = touched ? errors : {};

  const send = async (replace) => {
    setBusy(true);
    setProblem(null);
    try {
      await startJob({ repoPath: folder.trim(), name, chunker, replace, twin: twin && chunker === "ast" });
      setConfirm(null);
      onStarted?.();
    } catch (err) {
      const described = describeIndexError(err);
      if (described.kind === "confirm" && replace === undefined) {
        setConfirm({ tag: err.details?.tag ?? name, chunks: err.details?.chunks, graphRows: err.details?.graphRows });
      } else {
        setConfirm(null);
        setProblem({ ...described, jobId: err?.details?.jobId ?? null });
      }
    } finally {
      setBusy(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length === 0 && !busy) void send(undefined);
  };

  const fieldError = (field) => shown[field] ?? (problem?.field === field ? problem.message : null);

  return (
    <Card as="section" className={styles.card} aria-label="Index a new folder">
      <h2 className={styles.title}>Index a new folder</h2>
      <form className={styles.form} onSubmit={submit} noValidate>
        <Field
          label="Folder"
          helper="An absolute path on this computer."
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
          error={fieldError("folder")}
          placeholder="/home/you/work/billing-api"
          autoComplete="off"
          spellCheck={false}
          ref={folderRef}
        />
        <Field
          label="Name"
          helper="Lowercase letters, numbers, dots and dashes."
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldError("name")}
          placeholder="billing-api"
          autoComplete="off"
          spellCheck={false}
        />
        <div className={styles.group}>
          <span className={styles.groupLabel} id="how-to-read">
            How to read the code
          </span>
          <Segmented label="How to read the code" value={chunker} options={OPTIONS} onChange={setChunker} />
          {chunker === "ast" ? (
            <label className={styles.check}>
              <input type="checkbox" checked={twin} onChange={(e) => setTwin(e.target.checked)} />
              Also build a text-split baseline (for the Lab comparison)
            </label>
          ) : null}
        </div>

        {problem && problem.field === null ? (
          <StatusBanner tone="danger" icon="alert" title={problem.message} role="alert">
            {problem.hint ? (
              <p>
                <CopyText text={problem.hint} />
              </p>
            ) : null}
            {problem.kind === "running" && onViewJob ? (
              <Button variant="secondary" onClick={onViewJob}>
                View job
              </Button>
            ) : null}
          </StatusBanner>
        ) : null}
        {problem?.field && problem.hint ? <p className={styles.hint}>{problem.hint}</p> : null}

        <Button type="submit" icon={<PlusIcon size={16} />} disabled={busy} className={styles.submit}>
          Start indexing
        </Button>
      </form>

      {confirm ? (
        <TypedConfirm
          title={`Re-index “${confirm.tag}”?`}
          tag={confirm.tag}
          confirmLabel="Delete and re-index"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => send(confirm.tag)}
        >
          This deletes its {confirm.chunks ?? 0} chunks and {confirm.graphRows ?? 0} graph rows, then reads the folder
          again. Questions on {confirm.tag} won&apos;t work until it&apos;s done.
        </TypedConfirm>
      ) : null}
    </Card>
  );
}
