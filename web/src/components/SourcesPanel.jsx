import { useState } from "react";
import Badge from "./Badge.jsx";
import { ChevronIcon, SearchIcon } from "./icons/index.js";
import styles from "./SourcesPanel.module.css";

const FIRST_ROWS = 3;

const lineRange = (s) =>
  Number.isInteger(s.startLine) && Number.isInteger(s.endLine)
    ? `:${s.startLine === s.endLine ? s.startLine : `${s.startLine}-${s.endLine}`}`
    : "";

/** "vector + graph", "vector" or "graph": which retrievers contributed to this list. */
function retrieversUsed(sources) {
  const used = ["vector", "graph"].filter((name) => sources.some((s) => s.retrievers?.includes(name)));
  return used.length > 0 ? used.join(" + ") : "no retriever data";
}

/**
 * "Why these sources?": every document the model was shown, with the retriever(s) that found it. Graph documents list
 * each file they surface (`surfacedFiles`, already expanded from `metadata.files` by the API). A row opens the code
 * viewer; its chevron expands the preview and the surfaced files.
 * @param {{ sources: object[], warnings?: string[], onSelect?: (selection: { file: string, start: number | null, end: number | null }) => void }} props
 */
export default function SourcesPanel({ sources, warnings = [], onSelect }) {
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(() => new Set());
  if (!Array.isArray(sources) || sources.length === 0) return null;

  const visible = showAll ? sources : sources.slice(0, FIRST_ROWS);
  const hidden = sources.length - visible.length;
  const toggle = (rank) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(rank)) next.delete(rank);
      else next.add(rank);
      return next;
    });
  const select = (source) =>
    onSelect?.({
      file: source.source,
      start: Number.isInteger(source.startLine) ? source.startLine : null,
      end: Number.isInteger(source.endLine) ? source.endLine : null,
    });

  return (
    <section className={styles.panel} aria-label="Why these sources?">
      <header className={styles.header}>
        <SearchIcon size={16} />
        <h3 className={styles.title}>Why these sources?</h3>
        <span className={styles.summary}>
          {sources.length} found · {retrieversUsed(sources)}
        </span>
      </header>
      {warnings.includes("NO_GRAPH_ROWS") ? (
        <p className={styles.note}>This index has no graph, so only vector search ran.</p>
      ) : null}
      <ol className={styles.list}>
        {visible.map((source) => {
          const expanded = open.has(source.rank);
          const files = Array.isArray(source.surfacedFiles) ? source.surfacedFiles : [];
          return (
            <li key={source.rank} className={styles.item}>
              <div className={styles.row}>
                <span className={styles.rank}>{source.rank}</span>
                <button type="button" className={styles.path} onClick={() => select(source)}>
                  {source.source}
                  {lineRange(source)}
                </button>
                <span className={styles.badges}>
                  {source.vectorRank ? <Badge variant="vector">{`vector #${source.vectorRank}`}</Badge> : null}
                  {source.graphRank ? <Badge variant="graph">{`graph #${source.graphRank}`}</Badge> : null}
                </span>
                <button
                  type="button"
                  className={styles.toggle}
                  aria-expanded={expanded}
                  aria-label={`${expanded ? "Hide" : "Show"} details for source ${source.rank}`}
                  onClick={() => toggle(source.rank)}
                >
                  <ChevronIcon size={14} />
                </button>
              </div>
              {expanded ? (
                <div className={styles.details}>
                  {source.preview ? <pre className={styles.preview}>{source.preview}</pre> : null}
                  {files.length > 0 ? (
                    <>
                      <p className={styles.filesTitle}>
                        {source.kind === "graph" ? "Files this graph entry surfaces" : "File"}
                      </p>
                      <ul className={styles.files}>
                        {files.map((file) => (
                          <li key={file}>
                            <button
                              type="button"
                              className={styles.file}
                              onClick={() => onSelect?.({ file, start: null, end: null })}
                            >
                              {file}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {sources.length > FIRST_ROWS ? (
        <button type="button" className={styles.more} onClick={() => setShowAll(!showAll)} aria-expanded={showAll}>
          {showAll ? "Show fewer" : `Show ${hidden} more`}
        </button>
      ) : null}
    </section>
  );
}
