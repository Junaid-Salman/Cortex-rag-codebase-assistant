import { Highlight, Prism } from "prism-react-renderer";
import { useEffect, useRef, useState } from "react";
import { getFile, graphByFile } from "../api/endpoints.js";
import { getCopy } from "../lib/errorCopy.js";
import { clampRange, fileCache, symbolCache } from "../lib/codeCache.js";
import { classifyToken, grammarFor, MAX_HIGHLIGHT_LINES } from "../lib/syntax.js";
import Button from "./Button.jsx";
import { FileIcon, PlusIcon } from "./icons/index.js";
import CopyText from "./CopyText.jsx";
import StateCard from "./StateCard.jsx";
import StatusBanner from "./StatusBanner.jsx";
import styles from "./CodeViewer.module.css";

const rangeLabel = (a, b) => (a === b ? `line ${a}` : `lines ${a}-${b}`);

/** The card for a file the API refused: Cortex's copy per code (`file` context), plus the attach button when useful. */
function errorCard(error, onAttach) {
  const copy = getCopy(error?.code, "file", error);
  return {
    title: copy.title,
    body: copy.body,
    actions:
      error?.code === "NO_REPO_ROOT" && onAttach ? (
        <Button icon={<PlusIcon size={16} />} onClick={onAttach}>
          Attach folder
        </Button>
      ) : null,
  };
}

/**
 * The centre column: one file, with the cited line ranges highlighted (`cited-line` background and a pink edge) and
 * scrolled into view. Code is rendered as React elements token by token (never as HTML), in the three Figma colours.
 * Function names the graph knows are buttons that report `onSymbolSelect(name)`.
 * @param {{ tag: string, selection: { file: string, start: number | null, end: number | null, ranges?: { start: number, end: number }[] } | null,
 *   onSymbolSelect?: (name: string) => void, onAttach?: () => void, onBrowse?: () => void }} props
 */
export default function CodeViewer({ tag, selection, onSymbolSelect, onAttach, onBrowse }) {
  const file = selection?.file ?? null;
  const key = file ? `${tag}\u0000${file}` : null;
  const [loaded, setLoaded] = useState({ key: null });
  const [symbolState, setSymbolState] = useState({ key: null, symbols: [] });
  const bodyRef = useRef(null);

  // Fetch the file once; state is only set from the promise callbacks.
  useEffect(() => {
    if (!key || fileCache.has(key)) return undefined;
    let alive = true;
    getFile(tag, file)
      .then((data) => {
        fileCache.set(key, data);
        if (alive) setLoaded({ key, data });
      })
      .catch((error) => {
        if (alive) setLoaded({ key, error });
      });
    return () => {
      alive = false;
    };
  }, [key, tag, file]);

  // Symbols for the clickable function names; failure just means no buttons.
  useEffect(() => {
    if (!key) return undefined;
    if (symbolCache.has(key)) return undefined;
    let alive = true;
    graphByFile(tag, file)
      .then((graph) => {
        const symbols = Array.isArray(graph.symbolsInFile) ? graph.symbolsInFile : [];
        symbolCache.set(key, symbols);
        if (alive) setSymbolState({ key, symbols });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key, tag, file]);

  const data = key ? (fileCache.get(key) ?? (loaded.key === key ? loaded.data : null)) : null;
  const error = key && loaded.key === key ? loaded.error : null;
  const symbols = key ? (symbolCache.get(key) ?? (symbolState.key === key ? symbolState.symbols : [])) : [];

  const total = data?.lines?.length ?? 0;
  // Every valid cited range of the answer, plus the clicked one (a source row has no chip behind it).
  const requested = [
    ...(selection?.ranges ?? []),
    ...(Number.isInteger(selection?.start) ? [{ start: selection.start, end: selection.end }] : []),
  ];
  const ranges = requested.map((r) => clampRange(r.start, r.end, total)).filter(Boolean);
  const focus = clampRange(selection?.start, selection?.end, total);
  const firstCited = focus?.[0] ?? null;

  // Bring the selected range into view once the lines are on screen.
  useEffect(() => {
    if (!data || firstCited === null) return;
    bodyRef.current?.querySelector(`[data-line="${firstCited}"]`)?.scrollIntoView({ block: "center" });
  }, [data, firstCited, key]);

  if (!selection) {
    return (
      <div className={styles.empty}>
        <p>Pick a citation or a source to see the code.</p>
        {onBrowse ? (
          <Button variant="secondary" icon={<FileIcon size={16} />} onClick={onBrowse}>
            Browse files
          </Button>
        ) : null}
      </div>
    );
  }

  const header = (
    <header className={styles.header}>
      <FileIcon size={18} />
      <span className={styles.path} title={file}>
        {file}
      </span>
      {focus ? (
        <span className={styles.pill}>
          <span className={styles.pillDot} aria-hidden="true" />
          {rangeLabel(focus[0], focus[1])} cited
        </span>
      ) : data ? (
        <span className={styles.pillQuiet}>whole file</span>
      ) : null}
    </header>
  );

  if (error) {
    const card = errorCard(error, onAttach);
    return (
      <div className={styles.viewer}>
        {header}
        <div className={styles.cardWrap}>
          <StateCard icon={<FileIcon size={36} />} title={card.title} actions={card.actions}>
            <CopyText text={card.body} />
          </StateCard>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className={styles.viewer} aria-busy="true">
        {header}
        <div className={styles.skeleton} aria-label="Loading the file">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} style={{ width: `${40 + ((i * 37) % 55)}%` }} />
          ))}
        </div>
      </div>
    );
  }

  const lines = data.lines;
  const language = total <= MAX_HIGHLIGHT_LINES ? grammarFor(file, data.language) : null;
  const inCited = (n) => ranges.some(([a, b]) => n >= a && n <= b);
  const symbolByLine = new Map();
  for (const s of symbols) {
    if (Number.isInteger(s.startLine) && !symbolByLine.has(s.startLine)) symbolByLine.set(s.startLine, s.name);
  }

  const renderRow = (line, tokenLine) => {
    const symbol = symbolByLine.get(line.n);
    let symbolDone = false;
    const content = tokenLine
      ? tokenLine.map((token, i) => {
          const kind = classifyToken(token.types, token.content);
          if (symbol && !symbolDone && token.content === symbol) {
            symbolDone = true;
            return (
              <button
                key={i}
                type="button"
                className={`${styles.symbol} ${styles[kind]}`}
                aria-label={`Open ${symbol} in the graph`}
                onClick={() => onSymbolSelect?.(symbol)}
              >
                {token.content}
              </button>
            );
          }
          return (
            <span key={i} className={styles[kind]}>
              {token.content}
            </span>
          );
        })
      : line.text;
    return (
      <div key={line.n} className={styles.row} data-line={line.n} data-cited={inCited(line.n)}>
        <span className={styles.num} aria-hidden="true">
          {line.n}
        </span>
        <span className={styles.code}>{content}</span>
      </div>
    );
  };

  return (
    <div className={styles.viewer}>
      {header}
      {data.stale === true ? (
        <div className={styles.bannerWrap}>
          <StatusBanner tone="warning" icon="alert" title="This file changed after it was indexed">
            <p>Cited lines may have moved.</p>
          </StatusBanner>
        </div>
      ) : null}
      <p className="visually-hidden" aria-live="polite">
        {focus ? `Showing ${rangeLabel(focus[0], focus[1])}` : "Showing the whole file"}
      </p>
      <div className={styles.body} ref={bodyRef} tabIndex={0} aria-label={`Code of ${file}`}>
        {language ? (
          <Highlight
            prism={Prism}
            theme={{ plain: {}, styles: [] }}
            code={lines.map((l) => l.text).join("\n")}
            language={language}
          >
            {({ tokens }) =>
              // Prism also splits on a lone \r (the API splits on \n only); when the counts differ, pairing tokens
              // with lines by index would paint the wrong text, so show plain rows instead.
              lines.map((line, i) => renderRow(line, tokens.length === lines.length ? tokens[i] : null))
            }
          </Highlight>
        ) : (
          lines.map((line) => renderRow(line, null))
        )}
      </div>
      <footer className={styles.footer}>Tip: click a function name to open it in the graph</footer>
    </div>
  );
}
