import { useEffect, useState } from "react";
import { graphByFile, graphBySymbol } from "../api/endpoints.js";
import { getCopy } from "../lib/errorCopy.js";
import { focusKey, symbolContaining } from "../lib/graphFocus.js";
import Button from "./Button.jsx";
import CopyText from "./CopyText.jsx";
import GraphDiagram from "./GraphDiagram.jsx";
import { GraphIcon } from "./icons/index.js";
import StateCard from "./StateCard.jsx";
import StatusBanner from "./StatusBanner.jsx";
import styles from "./GraphPanel.module.css";

const lineRef = (line) => (Number.isInteger(line) ? `:${line}` : "");
const range = (d) =>
  Number.isInteger(d.startLine) && Number.isInteger(d.endLine)
    ? `:${d.startLine === d.endLine ? d.startLine : `${d.startLine}-${d.endLine}`}`
    : "";

/**
 * Work out what to show for a focus. A bare `symbol` goes straight to `graphBySymbol`; a `file` (+ optional first
 * line of a cited chunk) first asks the file's symbols, picks the one containing the line, and falls back to a file
 * view when none does. "Imported by" always comes from the defining file's importers.
 */
async function resolve(tag, focus) {
  let symbol = focus.symbol ?? null;
  let fileGraph = null;
  if (!symbol) {
    fileGraph = await graphByFile(tag, focus.file);
    if ((fileGraph.warnings ?? []).includes("NO_GRAPH_ROWS")) return { kind: "nograph" };
    symbol = symbolContaining(fileGraph.symbolsInFile, focus.line);
    if (!symbol) return { kind: "file", file: focus.file, fileGraph };
  }
  const graph = await graphBySymbol(tag, symbol);
  if ((graph.warnings ?? []).includes("NO_GRAPH_ROWS")) return { kind: "nograph" };
  const defining = graph.definitions?.[0]?.file ?? focus.file ?? null;
  let importers = [];
  if (defining) {
    try {
      importers = (fileGraph ?? (await graphByFile(tag, defining))).importers ?? [];
    } catch {
      // The lists below are best effort; the symbol itself is already known.
    }
  }
  return { kind: "symbol", symbol, graph, importers };
}

function Group({ title, children }) {
  return (
    <section className={styles.group}>
      <h3 className={styles.groupTitle}>{title}</h3>
      <ul className={styles.rows}>{children}</ul>
    </section>
  );
}

/**
 * One row per calling file (S0-6): the first call line, and "+N" for the other call sites, which expands to one
 * row per line. Every line still opens that file at that line.
 */
function CallerGroup({ file, lines, onOpen }) {
  const [open, setOpen] = useState(false);
  const extra = lines.slice(1);
  return (
    <li className={styles.row}>
      <div className={styles.groupRow}>
        <button type="button" className={styles.rowButton} title={file} onClick={() => onOpen(at(file, lines[0]))}>
          <span className={styles.path}>{file}</span>
          <span className={styles.ref}>{lineRef(lines[0])}</span>
        </button>
        {extra.length > 0 ? (
          <button
            type="button"
            className={styles.more}
            aria-expanded={open}
            aria-label={`${open ? "Hide" : "Show"} ${extra.length} more call ${extra.length === 1 ? "site" : "sites"} in ${file}`}
            onClick={() => setOpen(!open)}
          >
            +{extra.length}
          </button>
        ) : null}
      </div>
      {open ? (
        <ul className={styles.sites}>
          {extra.map((line, i) => (
            <li key={`${line}:${i}`}>
              <button type="button" className={styles.siteButton} onClick={() => onOpen(at(file, line))}>
                {lineRef(line) || "whole file"}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

const at = (file, line) => ({
  file,
  start: Number.isInteger(line) ? line : null,
  end: Number.isInteger(line) ? line : null,
});

function FileRow({ file, line, onOpen }) {
  return (
    <li className={styles.row}>
      <button
        type="button"
        className={styles.rowButton}
        title={file}
        onClick={() =>
          onOpen({ file, start: Number.isInteger(line) ? line : null, end: Number.isInteger(line) ? line : null })
        }
      >
        <span className={styles.path}>{file}</span>
        <span className={styles.ref}>{lineRef(line)}</span>
      </button>
    </li>
  );
}

/**
 * The right column: how the focused function connects (callers, callees, importers) as a small diagram plus lists.
 * @param {{ tag: string, focus: { symbol?: string, file?: string, line?: number | null } | null, twin?: string | null,
 *   onOpen: (selection: { file: string, start: number | null, end: number | null }) => void,
 *   onSymbol: (name: string) => void, onSwitch?: (tag: string) => void }} props
 */
export default function GraphPanel({ tag, focus, twin = null, onOpen, onSymbol, onSwitch }) {
  const key = focusKey(tag, focus);
  const [result, setResult] = useState({ key: null });

  const focusSymbol = focus?.symbol;
  const focusFile = focus?.file;
  const focusLine = focus?.line;
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    resolve(tag, { symbol: focusSymbol, file: focusFile, line: focusLine })
      .then((value) => {
        if (alive) setResult({ key, value });
      })
      .catch((error) => {
        if (alive) setResult({ key, error });
      });
    return () => {
      alive = false;
    };
  }, [key, tag, focusSymbol, focusFile, focusLine]);

  if (!key) {
    return (
      <p className={styles.hint}>Pick a citation, or click a function name in the code, to see how it connects.</p>
    );
  }
  if (result.key !== key) return <div className={styles.loading} aria-busy="true" aria-label="Loading the graph" />;

  const { value, error } = result;
  if (error) {
    const copy = getCopy(error.code, "default", error);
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

  if (value.kind === "nograph") {
    return (
      <StateCard
        icon={<GraphIcon size={36} />}
        title="No graph for this index"
        actions={
          twin && onSwitch ? (
            <Button variant="ghost" onClick={() => onSwitch(twin)}>
              Switch to {twin}
            </Button>
          ) : null
        }
      >
        {tag} was built with the simple text split, so it has no call or import graph. Answers use vector search only.
      </StateCard>
    );
  }

  if (value.kind === "file") {
    const { fileGraph, file } = value;
    const symbols = fileGraph.symbolsInFile ?? [];
    const imports = (fileGraph.imports ?? []).filter((i) => i.resolvedFile && !i.external);
    return (
      <div className={styles.panel}>
        <header>
          <h2 className={styles.title}>
            <GraphIcon size={18} />
            <span className={styles.name} title={file}>
              {file}
            </span>
          </h2>
          <p className={styles.subtitle}>file view · no single function matches the cited lines</p>
        </header>
        {symbols.length > 0 ? (
          <Group title={`Functions · ${symbols.length}`}>
            {symbols.map((s) => (
              <li key={`${s.name}:${s.startLine}`} className={styles.row}>
                <button type="button" className={styles.rowButton} onClick={() => onSymbol(s.name)}>
                  <span className={styles.path}>{s.name}</span>
                  <span className={styles.ref}>{lineRef(s.startLine)}</span>
                </button>
              </li>
            ))}
          </Group>
        ) : (
          <p className={styles.hint}>The graph knows no functions in this file.</p>
        )}
        {imports.length > 0 ? (
          <Group title={`Imports · ${imports.length}`}>
            {imports.map((i) => (
              <FileRow key={i.resolvedFile} file={i.resolvedFile} onOpen={onOpen} />
            ))}
          </Group>
        ) : null}
        {fileGraph.importers?.length > 0 ? (
          <Group title="Imported by">
            {fileGraph.importers.map((i) => (
              <FileRow key={i.file} file={i.file} onOpen={onOpen} />
            ))}
          </Group>
        ) : null}
      </div>
    );
  }

  const { symbol, graph, importers } = value;
  const defs = graph.definitions ?? [];
  const callers = graph.callers ?? [];
  const callees = graph.callees ?? [];
  const callerGroups = [];
  for (const c of callers) {
    const group = callerGroups.find((g) => g.file === c.file);
    if (group) group.lines.push(c.line);
    else callerGroups.push({ file: c.file, lines: [c.line] });
  }
  const callerFiles = { size: callerGroups.length };
  const first = defs[0];

  return (
    <div className={styles.panel}>
      <header>
        <h2 className={styles.title}>
          <GraphIcon size={18} />
          <span className={styles.name} title={symbol}>
            {symbol}
          </span>
        </h2>
        {first ? (
          // Basename + range on one line (Figma); the full path is the tooltip. The name ellipsizes, the range never wraps.
          <p className={styles.subtitle} title={first.file}>
            <span>function ·&nbsp;</span>
            <span className={styles.where}>{first.file.split("/").pop()}</span>
            <span className={styles.range}>{range(first)}</span>
          </p>
        ) : (
          <p className={styles.subtitle}>not defined in this index</p>
        )}
      </header>
      {graph.ambiguous && defs.length > 1 ? (
        <StatusBanner tone="warning" icon="alert" title={`${defs.length} functions are called ${symbol}`}>
          <p>Name-based graph: these may be different functions, so the lists below mix them.</p>
          <ul className={styles.defs}>
            {defs.map((d) => (
              <li key={`${d.file}:${d.startLine}`}>
                <button
                  type="button"
                  className={styles.defButton}
                  onClick={() => onOpen({ file: d.file, start: d.startLine ?? null, end: d.endLine ?? null })}
                >
                  {d.file}
                  {range(d)}
                </button>
              </li>
            ))}
          </ul>
        </StatusBanner>
      ) : null}
      <GraphDiagram symbol={symbol} callers={callers} callees={callees} />
      {callers.length > 0 ? (
        <Group title={`Called by · ${callerFiles.size} ${callerFiles.size === 1 ? "file" : "files"}`}>
          {callerGroups.map((g) => (
            <CallerGroup key={g.file} file={g.file} lines={g.lines} onOpen={onOpen} />
          ))}
        </Group>
      ) : null}
      {callees.length > 0 ? (
        <Group title="Calls">
          {callees.map((c) => (
            <li key={c.name} className={styles.row}>
              {c.definitions?.length > 0 ? (
                <button type="button" className={styles.rowButton} onClick={() => onSymbol(c.name)}>
                  <span className={styles.path}>{c.name}</span>
                </button>
              ) : (
                <span className={`${styles.rowButton} ${styles.plain}`}>
                  <span className={styles.path}>{c.name}</span>
                </span>
              )}
            </li>
          ))}
        </Group>
      ) : null}
      {importers.length > 0 ? (
        <Group title="Imported by">
          {importers.map((i) => (
            <FileRow key={i.file} file={i.file} onOpen={onOpen} />
          ))}
        </Group>
      ) : null}
    </div>
  );
}
