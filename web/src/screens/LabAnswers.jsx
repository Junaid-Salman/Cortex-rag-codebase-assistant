import { useEffect, useState } from "react";
import AnswerColumn from "../components/AnswerColumn.jsx";
import Button from "../components/Button.jsx";
import CommandBox from "../components/CommandBox.jsx";
import ErrorCard from "../components/ErrorCard.jsx";
import FileChip from "../components/FileChip.jsx";
import StateCard from "../components/StateCard.jsx";
import StatusBanner from "../components/StatusBanner.jsx";
import { orderAnswerSets } from "../lib/labData.js";
import { getEvalReview } from "../api/endpoints.js";
import { RichInline } from "../components/ReviewText.jsx";
import { getCopy } from "../lib/errorCopy.js";
import { parseRich } from "../lib/markdown.js";
import { reviewRowFor } from "../lib/labData.js";
import { useEvalResource } from "../state/useEvalResource.js";
import { useOpenInAsk } from "../state/useOpenInAsk.js";
import styles from "./LabAnswers.module.css";

/**
 * The Answers view: one question, answered by every saved answer set side by side. Data and the question choice
 * come from `LabScreen` (it needs the answered list for the top bar's prev/next); this renders them.
 * @param {{ data: ReturnType<typeof import("../state/useAnswersData.js").useAnswersData>,
 *   current: string | null, fallbackFrom: string | null }} props
 */
export default function LabAnswers({ data, current, fallbackFrom }) {
  const { list, dataset } = data;
  const sets = orderAnswerSets(data.sets);
  const ask = useOpenInAsk(dataset.data?.repo);
  const review = useEvalResource("review", getEvalReview);

  // An unknown or unanswered id in the URL is replaced (not pushed) by the question shown, and the note keeps saying
  // so after the URL no longer carries the old id (state set while rendering, from props, as React documents).
  const [note, setNote] = useState(null);
  if (fallbackFrom && current && (note?.from !== fallbackFrom || note?.to !== current)) {
    setNote({ from: fallbackFrom, to: current });
  }
  useEffect(() => {
    if (fallbackFrom && current) window.history.replaceState(null, "", `#/lab/answers/${encodeURIComponent(current)}`);
  }, [fallbackFrom, current]);

  if (list.status === "loading" || list.status === "idle") {
    return <div className={styles.skeleton} aria-busy="true" aria-label="Loading the answers" />;
  }
  if (list.status === "error") {
    return (
      <ErrorCard error={list.error} context="eval">
        <Button variant="secondary" onClick={list.retry}>
          Try again
        </Button>
      </ErrorCard>
    );
  }
  if (sets.length === 0) {
    return (
      <StateCard title="No saved answers yet">
        <p>
          Answers are generated from the command line. Generating takes 1-8 minutes per answer on CPU, so run it in the
          background.
        </p>
        <CommandBox command="node src/eval/generateAnswers.js --prompt cited" />
      </StateCard>
    );
  }

  // Until every set is in, the question is only the one asked for in the URL (or none yet): wait, don't guess.
  const failedSets = sets.filter((set) => set.status === "error");
  const retryCard = (set) => (
    <ErrorCard key={set.id} error={set.error} context="eval">
      <Button variant="secondary" onClick={set.retry}>
        Try again
      </Button>
    </ErrorCard>
  );
  const datasetCard =
    dataset.status === "error" ? (
      <ErrorCard error={dataset.error} context="eval">
        <Button variant="secondary" onClick={dataset.retry}>
          Try again
        </Button>
      </ErrorCard>
    ) : null;
  if (!current) {
    if (failedSets.length > 0 || datasetCard) {
      return (
        <>
          {datasetCard}
          {failedSets.map(retryCard)}
        </>
      );
    }
    if (!data.settled) {
      return <div className={styles.skeleton} aria-busy="true" aria-label="Loading the answers" />;
    }
    return (
      <StateCard title="None of the saved answers match a question in the current question set">
        <p>The saved answers and the question set have no question in common, so there is nothing to show.</p>
      </StateCard>
    );
  }

  const answers = sets.map((set) => ({
    set,
    answer: set.status === "ready" ? set.data.answers?.find((a) => a.id === current) : null,
  }));
  const shown = answers.filter(({ set, answer }) => set.status !== "ready" || answer);
  const first = answers.find((a) => a.answer)?.answer;
  const question = dataset.data?.questions?.find((q) => q.id === current);
  const type = question?.type ?? first?.type;
  const expected = first?.expectedFiles ?? question?.expectedFiles ?? [];
  const model = sets.find((s) => s.status === "ready")?.data.meta?.model;
  const showNote = note && note.to === current;

  return (
    <>
      {showNote ? (
        <StatusBanner tone="warning" icon="alert" title={`No saved answer for ${note.from}; showing ${note.to}`} />
      ) : null}
      {datasetCard}
      {dataset.data?.status === "draft" ? (
        <StatusBanner tone="warning" icon="alert" title="The question set is still a draft" />
      ) : null}
      <StatusBanner
        tone="neutral"
        icon="clock"
        title={`Most answers were generated before the comment-chunk fix${model ? ` (model ${model})` : ""}`}
      />
      <header className={styles.question}>
        <p className={styles.meta}>
          {current}
          {type ? ` · ${type}` : ""}
        </p>
        <h2 className={styles.text}>{question?.question ?? first?.question ?? ""}</h2>
        {expected.length > 0 ? (
          <div className={styles.expected}>
            <span className={styles.expectedLabel}>Expected files:</span>
            {expected.map((file) => (
              <FileChip key={file} file={file} label={file} ask={ask} />
            ))}
          </div>
        ) : null}
      </header>
      <div className={styles.columns} data-count={Math.min(shown.length, 3)}>
        {shown.map(({ set, answer }) =>
          set.status === "ready" ? (
            <AnswerColumn key={set.id} meta={set.data.meta} answer={answer} ask={ask} />
          ) : set.status === "error" ? (
            retryCard(set)
          ) : (
            <div key={set.id} className={styles.skeleton} aria-busy="true" aria-label={`Loading ${set.id}`} />
          ),
        )}
      </div>
      <ReviewStrip review={review} id={current} />
    </>
  );
}

/** The per-question note from review.md (Q36): the legacy and cited cells inline, and a link to the whole review. */
function ReviewStrip({ review, id }) {
  if (review.status === "error") {
    if (review.error?.code === "NOT_FOUND") return null; // no review file: no strip, no noise
    const copy = getCopy(review.error?.code, "review", review.error);
    return (
      <p className={styles.reviewError}>
        {copy.title}{" "}
        <button type="button" className={styles.retry} onClick={review.retry}>
          Try again
        </button>
      </p>
    );
  }
  const row = review.status === "ready" ? reviewRowFor(review.data?.text, id) : null;
  if (!row) return null;
  return (
    <aside className={styles.strip} aria-label={`Review notes for ${id}`}>
      <span className={styles.dot} aria-hidden="true" />
      <div className={styles.stripText}>
        <p className={styles.stripTitle}>Review notes for {id}</p>
        <p>
          <span className={styles.stripLabel}>Legacy:</span> <RichInline parts={parseRich(row.legacy)} />
        </p>
        <p>
          <span className={styles.stripLabel}>Cited:</span> <RichInline parts={parseRich(row.cited)} />
        </p>
      </div>
      <a className={styles.stripLink} href="#/lab/review">
        Open the full review
      </a>
    </aside>
  );
}
