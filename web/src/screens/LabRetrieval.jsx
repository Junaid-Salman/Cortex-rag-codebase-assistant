import { getEvalDataset, getEvalRun } from "../api/endpoints.js";
import Button from "../components/Button.jsx";
import ErrorCard from "../components/ErrorCard.jsx";
import MetricChart from "../components/MetricChart.jsx";
import QuestionTable from "../components/QuestionTable.jsx";
import StatCard from "../components/StatCard.jsx";
import StatusBanner from "../components/StatusBanner.jsx";
import TypeBars from "../components/TypeBars.jsx";
import { formatDate } from "../lib/format.js";
import {
  compareDelta,
  delta,
  formatMetric,
  kKey,
  METRICS,
  orderConfigs,
  orderTypes,
  questionRows,
} from "../lib/labData.js";
import { useEvalResource } from "../state/useEvalResource.js";
import { useOpenInAsk } from "../state/useOpenInAsk.js";
import styles from "./LabRetrieval.module.css";

const CARDS = ["recall", "hit", "mrr", "precision"]; // Figma order
const METRIC_LABEL = Object.fromEntries(METRICS.map((m) => [m.key, m.label]));

/**
 * The Retrieval view's overview: four hybrid stat cards, the metrics chart and recall by question type, from one
 * `GET /eval/runs/:id` (every k is in the payload, so switching k never fetches). A compared run is a second fetch.
 * @param {{ run: { id: string, status?: string }, compare?: { id: string, createdAt?: string } | null, k: number }} props
 */
export default function LabRetrieval({ run, compare, k }) {
  const main = useEvalResource(`run:${run.id}`, () => getEvalRun(run.id));
  const other = useEvalResource(compare ? `run:${compare.id}` : null, () => getEvalRun(compare.id));

  const dataset = useEvalResource("dataset", getEvalDataset); // shared with LabScreen: one request
  const ask = useOpenInAsk(dataset.data?.repo);

  const draft = run.status !== "reviewed";
  const banner = (
    <>
      {draft ? (
        <StatusBanner tone="warning" icon="alert" title="This run used a draft dataset — a smoke test, not a result" />
      ) : null}
      {dataset.data?.status === "draft" ? (
        <StatusBanner tone="warning" icon="alert" title="The question set is still a draft" />
      ) : null}
    </>
  );

  if (main.status === "error") {
    return (
      <>
        {banner}
        <ErrorCard error={main.error} context="eval">
          <Button variant="secondary" onClick={main.retry}>
            Try again
          </Button>
        </ErrorCard>
      </>
    );
  }
  if (main.status !== "ready") {
    return (
      <>
        {banner}
        <div className={styles.skeleton} aria-busy="true" aria-label="Loading the run" />
      </>
    );
  }

  const key = kKey(k);
  const slice = main.data.summary?.[key];
  const configs = orderConfigs(main.data.meta?.configs ?? Object.keys(slice?.overall ?? {}));
  const types = orderTypes(Object.keys(slice?.byType ?? {}));
  const otherSlice = other.status === "ready" ? other.data.summary?.[key] : null;
  const compareLabel = compare ? formatDate(compare.createdAt) || compare.id : "";

  const overall = slice?.overall ?? {};
  const naive = overall.naive;
  const hybrid = overall.hybrid;

  return (
    <>
      {banner}
      {compare && other.status === "error" ? (
        <ErrorCard error={other.error} context="eval">
          <Button variant="secondary" onClick={other.retry}>
            Try again
          </Button>
        </ErrorCard>
      ) : null}
      <div className={styles.stats}>
        {CARDS.map((metric) => (
          <StatCard
            key={metric}
            label={`${METRIC_LABEL[metric]} · hybrid`}
            value={formatMetric(metric, hybrid?.[metric])}
            delta={naive && hybrid ? delta(hybrid[metric], naive[metric]) : null}
            compare={otherSlice ? compareDelta(hybrid?.[metric], otherSlice.overall?.hybrid?.[metric]) : null}
            compareLabel={compareLabel}
          />
        ))}
      </div>
      <div className={styles.charts}>
        <MetricChart
          k={k}
          configs={configs}
          overall={overall}
          compare={otherSlice ? { label: compareLabel, overall: otherSlice.overall ?? {} } : null}
        />
        <TypeBars
          types={types}
          configs={configs}
          byType={slice?.byType ?? {}}
          compare={otherSlice ? { label: compareLabel, byType: otherSlice.byType ?? {} } : null}
        />
      </div>
      <QuestionTable
        rows={questionRows(main.data.perQuestion?.[key], dataset.data?.questions, configs)}
        configs={configs}
        k={k}
        compare={
          other.status === "ready"
            ? {
                label: compareLabel,
                rows: questionRows(other.data.perQuestion?.[key], dataset.data?.questions, configs),
              }
            : null
        }
        ask={ask}
      />
    </>
  );
}
