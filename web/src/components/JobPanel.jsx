import { useState } from "react";
import { getCopy } from "../lib/errorCopy.js";
import { formatElapsed } from "../lib/format.js";
import { jobSteps } from "../lib/jobStages.js";
import { useNow } from "../lib/useNow.js";
import { useJobs } from "../state/useJobs.js";
import Button from "./Button.jsx";
import Card from "./Card.jsx";
import CopyText from "./CopyText.jsx";
import Dialog from "./Dialog.jsx";
import { AlertIcon, CheckIcon, StopIcon } from "./icons/index.js";
import LensSpinner from "./LensSpinner.jsx";
import StatusBanner from "./StatusBanner.jsx";
import styles from "./JobPanel.module.css";

const MARKER_ICON = { done: CheckIcon, failed: AlertIcon, stopped: StopIcon };

function Step({ step }) {
  const Icon = MARKER_ICON[step.state];
  return (
    <li className={styles.step} data-state={step.state}>
      <span className={styles.marker} aria-hidden="true">
        {Icon ? <Icon size={14} /> : <span className={styles.markerDot} />}
      </span>
      <div>
        <p className={styles.stepTitle}>
          {step.title}
          <span className="visually-hidden"> ({step.state})</span>
        </p>
        {step.detail ? <p className={styles.stepDetail}>{step.detail}</p> : null}
      </div>
    </li>
  );
}

/**
 * The index job card ("Indexing <tag>"): header with elapsed time, "Step n of N" bar, step rows, the log tail, and
 * Cancel while running. A finished job stays until dismissed so its outcome is readable.
 * @param {{ onRetry?: (job: object) => void, panelRef?: import("react").Ref<HTMLElement> }} props
 */
export default function JobPanel({ onRetry, panelRef }) {
  const { job, running, note, cancel, dismissJob } = useJobs();
  const [confirming, setConfirming] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const now = useNow(running);
  if (!job) return null;
  const cancelCopy = cancelError ? getCopy(cancelError.code, "job", cancelError) : null;

  const { steps, done, total, label } = jobSteps(job);
  const started = Date.parse(job.startedAt);
  const ended = job.endedAt ? Date.parse(job.endedAt) : now;
  const elapsed = Number.isNaN(started) ? "" : formatElapsed(ended - started);
  const mode = job.chunker === "naive" ? "Text split" : "AST + graph";
  const title =
    job.status === "succeeded"
      ? `Indexed ${job.tag}`
      : job.status === "failed"
        ? `Indexing ${job.tag} failed`
        : job.status === "cancelled"
          ? `Indexing ${job.tag} stopped`
          : `Indexing ${job.tag}`;
  const logLines = (job.status === "failed" && job.stderrTail?.length ? job.stderrTail : job.logTail) ?? [];

  const doCancel = async () => {
    try {
      await cancel();
      setConfirming(false);
    } catch (err) {
      setCancelError(err);
      setConfirming(false);
    }
  };

  return (
    <Card as="section" className={styles.card} aria-label="Index job" ref={panelRef}>
      <header className={styles.header}>
        {running ? <LensSpinner /> : null}
        <div className={styles.headerText}>
          <h2 className={styles.title}>{title}</h2>
          <p className={styles.meta}>
            {mode} · {running ? `started ${elapsed} ago` : `took ${elapsed}`}
          </p>
        </div>
      </header>

      <div className={styles.progress}>
        <div
          className={styles.bar}
          role="progressbar"
          aria-label="Index progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-valuetext={label}
        >
          <span className={styles.fill} style={{ width: `${(done / total) * 100}%` }} />
        </div>
        <p className={styles.label}>{label}</p>
      </div>

      <ol className={styles.steps}>
        {steps.map((step) => (
          <Step key={step.id} step={step} />
        ))}
      </ol>

      {logLines.length > 0 ? (
        <pre className={styles.log} aria-label="Job log">
          {logLines.join("\n")}
        </pre>
      ) : null}

      {note ? <StatusBanner tone="warning" icon="alert" title={note} /> : null}
      {cancelError ? (
        <StatusBanner tone="danger" icon="alert" title={cancelCopy.title} role="alert">
          {cancelCopy.body ? (
            <p>
              <CopyText text={cancelCopy.body} />
            </p>
          ) : null}
        </StatusBanner>
      ) : null}

      <div className={styles.actions}>
        {running ? (
          <Button variant="danger" onClick={() => setConfirming(true)}>
            Cancel job
          </Button>
        ) : (
          <>
            {job.status === "failed" && onRetry ? (
              <Button variant="secondary" onClick={() => onRetry(job)}>
                Try again
              </Button>
            ) : null}
            <Button variant="ghost" onClick={dismissJob}>
              Close
            </Button>
          </>
        )}
      </div>

      {confirming ? (
        <Dialog title="Cancel this job?" onClose={() => setConfirming(false)}>
          <p className={styles.confirmText}>
            The index will be left partial: {job.tag} may be half written until you re-index it.
          </p>
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Keep running
            </Button>
            <Button variant="danger-solid" onClick={doCancel}>
              Cancel job
            </Button>
          </div>
        </Dialog>
      ) : null}
    </Card>
  );
}
