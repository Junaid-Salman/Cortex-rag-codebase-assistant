import { useState } from "react";
import { getEvalDataset, getEvalReview, getEvalRun, listEvalRuns } from "../api/endpoints.js";
import ErrorCard from "../components/ErrorCard.jsx";
import CommandBox from "../components/CommandBox.jsx";
import LabTopBar from "../components/LabTopBar.jsx";
import Button from "../components/Button.jsx";
import Segmented from "../components/Segmented.jsx";
import Select from "../components/Select.jsx";
import StateCard from "../components/StateCard.jsx";
import StatusBanner from "../components/StatusBanner.jsx";
import { reloadEval } from "../lib/evalCache.js";
import { getCopy } from "../lib/errorCopy.js";
import { caveatText, defaultRun, kKey, neighbours, resolveQuestion, runLabel } from "../lib/labData.js";
import { useLabRoute } from "../lib/useHashRoute.js";
import { useEvalResource } from "../state/useEvalResource.js";
import { useAnswersData } from "../state/useAnswersData.js";
import LabAnswers from "./LabAnswers.jsx";
import LabReview from "./LabReview.jsx";
import LabRetrieval from "./LabRetrieval.jsx";
import styles from "./LabScreen.module.css";

const RUN_KEY = "cortex.lab.run";
const COMPARE_KEY = "cortex.lab.compare";
const K_KEY = "cortex.lab.k";
const NO_COMPARE = "";

const readStored = (key) => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const writeStored = (key, value) => {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
};

/**
 * The Lab: eval results from the read-only `/eval/*` routes. It owns the run, compare and k choices (kept in
 * `localStorage`, validated against the run list on every render) and its own top bar (Q49); the three views are
 * placeholders until Steps 4-7. `mainClassName` is the Shell's scroll container class, so the Lab scrolls like the
 * other screens.
 * @param {{ mainClassName?: string }} props
 */
export default function LabScreen({ mainClassName }) {
  const { view, questionId } = useLabRoute();
  const runs = useEvalResource("runs", listEvalRuns);
  const dataset = useEvalResource("dataset", getEvalDataset);
  const [stored, setStored] = useState(() => ({
    run: readStored(RUN_KEY),
    compare: readStored(COMPARE_KEY),
    k: readStored(K_KEY),
  }));

  const list = runs.data?.runs ?? [];
  const storedRun = stored.run ? list.find((r) => r.id === stored.run) : null;
  const run = storedRun ?? defaultRun(list);
  // A remembered run that has since been deleted falls back to the newest reviewed one, and says so.
  const staleRun = runs.status === "ready" && Boolean(stored.run) && !storedRun;
  const compare = stored.compare && stored.compare !== run?.id ? list.find((r) => r.id === stored.compare) : null;
  const ks = run?.ks ?? [];
  const k = ks.find((x) => kKey(x) === stored.k) ?? (ks.includes(5) ? 5 : ks[0]);

  const choose = (patch) => {
    setStored((prev) => ({ ...prev, ...patch }));
    if ("run" in patch) writeStored(RUN_KEY, patch.run);
    if ("compare" in patch) writeStored(COMPARE_KEY, patch.compare);
    if ("k" in patch) writeStored(K_KEY, patch.k);
  };

  const answers = useAnswersData(view === "answers");
  // The question is decided only from a final list: every set in and none failed. Earlier, a question answered by a
  // set still loading (or one that returned an error) would look unanswered and replace the URL with another id (B1).
  const final = answers.settled && !answers.failed;
  const { id: current, fallbackFrom } = final
    ? resolveQuestion(answers.answered, questionId)
    : { id: questionId, fallbackFrom: null };
  const { prev, next } = final ? neighbours(answers.answered, current) : { prev: null, next: null };
  const answersHref = view === "answers" && current ? `#/lab/answers/${encodeURIComponent(current)}` : undefined;

  const controls =
    view === "retrieval" && run ? (
      <>
        <Select
          label="Run"
          prefix="Run ·"
          value={run.id}
          options={list.map((r) => ({ value: r.id, label: runLabel(r) }))}
          onChange={(id) => choose({ run: id })}
        />
        <Select
          label="Compare with"
          prefix="Compare with ·"
          value={compare?.id ?? NO_COMPARE}
          options={[
            { value: NO_COMPARE, label: "No comparison" },
            ...list.filter((r) => r.id !== run.id).map((r) => ({ value: r.id, label: runLabel(r) })),
          ]}
          onChange={(id) => choose({ compare: id || null })}
        />
        {ks.length > 1 ? (
          <Segmented
            label="Top k"
            value={String(k)}
            options={ks.map((x) => ({ value: String(x), label: `k = ${x}` }))}
            onChange={(value) => choose({ k: value })}
          />
        ) : null}
      </>
    ) : view === "answers" && current && final ? (
      <nav className={styles.nav} aria-label="Question navigation">
        {[
          { id: prev, text: `\u2190 ${prev}` },
          { id: next, text: `${next} \u2192` },
        ].map(({ id, text }, i) =>
          id ? (
            <a key={i} className={styles.navButton} href={`#/lab/answers/${encodeURIComponent(id)}`}>
              {text}
            </a>
          ) : (
            <span
              key={i}
              className={styles.navButton}
              aria-disabled="true"
              data-end="true"
              aria-label={i === 0 ? "No previous question" : "No next question"}
            >
              {i === 0 ? "\u2190" : "\u2192"}
            </span>
          ),
        )}
      </nav>
    ) : null;

  const n = dataset.data?.questions?.length;
  const repo = run?.repo ?? dataset.data?.repo;

  // The live region speaks once per outcome of the view's own data. A failure says nothing here: its error card is a
  // `role="alert"` and already speaks (S4). The same keys as `LabRetrieval` / `LabReview`, so no extra request.
  const selectedRun = useEvalResource(view === "retrieval" && run ? `run:${run.id}` : null, () => getEvalRun(run.id));
  const review = useEvalResource(view === "review" ? "review" : null, getEvalReview);
  const viewName = { retrieval: "Retrieval", answers: "Answers", review: "Review notes" }[view];
  const viewState =
    view === "answers"
      ? answers.list.status === "error"
        ? "error"
        : answers.settled
          ? answers.failed
            ? "error"
            : "ready"
          : "loading"
      : view === "review"
        ? review.status === "error" && review.error?.code === "NOT_FOUND"
          ? "missing"
          : review.status
        : runs.status === "ready" && run
          ? selectedRun.status
          : runs.status;
  const announce =
    viewState === "loading" || viewState === "idle"
      ? `Loading ${viewName}\u2026`
      : viewState === "missing"
        ? getCopy("NOT_FOUND", "review", review.error).title
        : viewState === "ready"
          ? `${viewName} loaded`
          : "";

  // Answers and Review carry the same caveat as Retrieval ("one sample per answer"), built from the same data; it
  // waits for the dataset so its repo and question count do not change under the reader.
  const sampleCaveat =
    view !== "retrieval" && dataset.status !== "loading" ? (
      <StatusBanner tone="warning" icon="alert" title={caveatText({ repo, n, unit: "sample" })} />
    ) : null;

  let body;
  if (view === "answers") {
    body = <LabAnswers data={answers} current={current} fallbackFrom={fallbackFrom} />;
  } else if (view === "review") {
    body = <LabReview />;
  } else if (runs.status === "loading" || runs.status === "idle") {
    body = <div className={styles.skeleton} aria-busy="true" aria-label="Loading the Lab" />;
  } else if (runs.status === "error") {
    body = (
      <ErrorCard error={runs.error} context="eval">
        <Button variant="secondary" onClick={runs.retry}>
          Try again
        </Button>
      </ErrorCard>
    );
  } else if (view === "retrieval") {
    body = (
      <>
        {list.length === 0 ? (
          <StateCard title="No eval runs yet">
            <p>
              Run the evaluation from the command line and its results will show up here. It needs live Supabase and
              Ollama, and it writes to src/eval/results/.
            </p>
            <CommandBox command="npm run eval" />
          </StateCard>
        ) : (
          <>
            <StatusBanner tone="warning" icon="alert" title={caveatText({ repo, n })} />
            {staleRun ? (
              <StatusBanner tone="warning" icon="alert" title="That run is no longer there">
                <p>Showing the newest reviewed run instead.</p>
              </StatusBanner>
            ) : null}
            {dataset.status === "error" ? (
              <ErrorCard error={dataset.error} context="eval">
                <Button variant="secondary" onClick={dataset.retry}>
                  Try again
                </Button>
              </ErrorCard>
            ) : null}
            {run ? <LabRetrieval run={run} compare={compare} k={k} /> : null}
          </>
        )}
      </>
    );
  }

  return (
    <>
      <LabTopBar view={view} answersHref={answersHref} onReload={reloadEval}>
        {controls}
      </LabTopBar>
      {/* One polite announcement per view: loading, then loaded, and nothing on failure (not per panel). */}
      <p className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>
      <main className={mainClassName} data-route="lab">
        <div className={styles.body}>
          {sampleCaveat}
          {body}
        </div>
      </main>
    </>
  );
}
