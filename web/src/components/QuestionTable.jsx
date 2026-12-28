import { useId, useState } from "react";
import { formatMetric, orderConfigs, recallChanged, recallTone, retrievedMarks, differs } from "../lib/labData.js";
import { ASK_LINK_TIPS } from "../state/useOpenInAsk.js";
import Badge from "./Badge.jsx";
import Card from "./Card.jsx";
import { CheckIcon, ChevronIcon, FileIcon, XIcon } from "./icons/index.js";
import styles from "./QuestionTable.module.css";

const NOT_IN_DATASET = "Question not in the current dataset";

/** "Open in Ask" for one path (Q41): a link when ready, a disabled note while indexing or busy, nothing otherwise. */
function AskLink({ ask, file }) {
  if (!ask || ask.status === "hidden") return null;
  if (ask.status !== "ready") {
    return (
      <span className={styles.askLink} aria-disabled="true" title={ASK_LINK_TIPS[ask.status]}>
        Open in Ask
      </span>
    );
  }
  return (
    <a
      className={styles.askLink}
      href={`#/ask?file=${encodeURIComponent(file)}`}
      title={ASK_LINK_TIPS.ready}
      aria-label={`Open ${file} in Ask`}
      onClick={ask.open}
    >
      Open in Ask
    </a>
  );
}

function FileRow({ file, ask, children }) {
  return (
    <li className={styles.fileRow}>
      {children}
      <span className={styles.path}>{file}</span>
      <AskLink ask={ask} file={file} />
    </li>
  );
}

const metricLine = (row) =>
  [
    `hit ${formatMetric("hit", row.hit === true ? 1 : row.hit === false ? 0 : row.hit)}`,
    `recall ${formatMetric("recall", row.recall)}`,
    `precision ${formatMetric("precision", row.precision)}`,
    `RR ${formatMetric("mrr", row.rr)}`,
  ].join(" · ");

/** The expanded row: expected files, one ranked retrieved list per config, then the dataset's evidence (Q33, Q34). */
function DrillDown({ id, row, configs, k, ask }) {
  const expected = Object.values(row.byConfig)[0]?.expected ?? [];
  const longest = Math.max(0, ...configs.map((c) => row.byConfig[c]?.retrieved?.length ?? 0));
  return (
    <div className={styles.drill} id={id} role="region" aria-label={`Details for ${row.id}`}>
      <div className={styles.columns}>
        <section className={styles.col}>
          <h4 className={styles.colTitle}>Expected files</h4>
          <ul className={styles.list}>
            {expected.map((file) => (
              <FileRow key={file} file={file} ask={ask}>
                <span className={styles.expectedIcon} role="img" aria-label="expected file">
                  <FileIcon size={14} />
                </span>
              </FileRow>
            ))}
          </ul>
        </section>
        {configs.map((config) => {
          const saved = row.byConfig[config];
          const marks = retrievedMarks(saved?.retrieved, saved?.expected);
          return (
            <section className={styles.col} key={config} aria-label={`Retrieved by ${config}`}>
              <h4 className={styles.colTitle}>Retrieved · {config}</h4>
              {saved ? <p className={styles.metrics}>{metricLine(saved)}</p> : <p className={styles.metrics}>—</p>}
              {marks.length === 0 ? (
                <p className={styles.empty}>Nothing retrieved</p>
              ) : (
                <ol className={styles.list}>
                  {marks.map((m) => (
                    <FileRow key={m.file} file={m.file} ask={ask}>
                      <span className={styles.rank}>{m.rank}</span>
                      <span
                        className={m.expected ? styles.hit : styles.miss}
                        role="img"
                        aria-label={m.expected ? "expected" : "not expected"}
                      >
                        {m.expected ? <CheckIcon size={14} /> : <XIcon size={14} />}
                      </span>
                    </FileRow>
                  ))}
                </ol>
              )}
            </section>
          );
        })}
      </div>
      {longest > k ? (
        <p className={styles.note}>
          Graph documents list every file they surface, so a config can retrieve more than k = {k} files.
        </p>
      ) : null}
      <section className={styles.evidence}>
        <h4 className={styles.colTitle}>Evidence (from the dataset)</h4>
        <p className={styles.evidenceText}>
          {row.evidence || (row.question ? "No evidence recorded." : NOT_IN_DATASET)}
        </p>
      </section>
    </div>
  );
}

/**
 * The per-question table (Q43): dataset order, one recall cell per config with its tone dot, a filter for questions
 * where the configs differ, and an expand button per row (the keyboard target) that opens the drill-down.
 * @param {{ rows: ReturnType<typeof import("../lib/labData.js").questionRows>, configs: string[], k: number,
 *   compare?: { label: string, rows: ReturnType<typeof import("../lib/labData.js").questionRows> } | null,
 *   ask?: { status: string, open: () => void } | null }} props
 */
export default function QuestionTable({ rows, configs, k, compare, ask }) {
  const [onlyDiffering, setOnlyDiffering] = useState(false);
  const [open, setOpen] = useState(() => new Set());
  const base = useId();
  const ordered = orderConfigs(configs);
  const shown = onlyDiffering ? rows.filter((r) => differs(r.byConfig)) : rows;
  const otherById = new Map((compare?.rows ?? []).map((r) => [r.id, r]));

  const toggle = (id) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Card className={styles.card} aria-label="Per-question results">
      <div className={styles.bar}>
        <h2 className={styles.title}>Per question</h2>
        <span className={styles.count} aria-live="polite">
          {shown.length} of {rows.length} questions
        </span>
        <label className={styles.filter}>
          <input type="checkbox" checked={onlyDiffering} onChange={(e) => setOnlyDiffering(e.target.checked)} />
          Only where configs differ
        </label>
      </div>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col" className={styles.q}>
                Q
              </th>
              <th scope="col" className={styles.type}>
                Type
              </th>
              <th scope="col">Question · recall per config</th>
              {ordered.map((c) => (
                <th key={c} scope="col" className={styles.cfg}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          {shown.map((row) => {
            const expanded = open.has(row.id);
            const panelId = `${base}-${row.id}`;
            const other = otherById.get(row.id);
            const changed = compare && other && ordered.some((c) => recallChanged(row.byConfig[c], other.byConfig[c]));
            return (
              <tbody key={row.id} className={styles.group} data-expanded={expanded}>
                <tr className={styles.row}>
                  <th scope="row" className={styles.q}>
                    <button
                      type="button"
                      className={styles.expand}
                      aria-expanded={expanded}
                      aria-controls={expanded ? panelId : undefined}
                      aria-label={`${expanded ? "Collapse" : "Expand"} ${row.id}`}
                      onClick={() => toggle(row.id)}
                    >
                      <span className={styles.id}>{row.id}</span>
                      <ChevronIcon size={14} />
                    </button>
                  </th>
                  <td className={styles.type}>{row.type ?? "—"}</td>
                  <td className={styles.question}>
                    {row.question ?? NOT_IN_DATASET}
                    {changed ? (
                      <>
                        {" "}
                        <Badge>changed vs {compare.label}</Badge>
                      </>
                    ) : null}
                  </td>
                  {ordered.map((c) => {
                    const recall = row.byConfig[c]?.recall;
                    return (
                      <td key={c} className={styles.cfg}>
                        <span className={styles.dot} data-tone={recallTone(recall)} aria-hidden="true" />
                        {formatMetric("recall", recall)}
                      </td>
                    );
                  })}
                </tr>
                {expanded ? (
                  <tr className={styles.detail}>
                    <td colSpan={3 + ordered.length}>
                      <DrillDown id={panelId} row={row} configs={ordered} k={k} ask={ask} />
                    </td>
                  </tr>
                ) : null}
              </tbody>
            );
          })}
        </table>
      </div>
    </Card>
  );
}
