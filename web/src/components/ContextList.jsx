import { useId, useState } from "react";
import { ChevronIcon, FileIcon } from "./icons/index.js";
import styles from "./ContextList.module.css";

const where = (doc) =>
  Number.isInteger(doc.startLine) && Number.isInteger(doc.endLine)
    ? `lines ${doc.startLine}-${doc.endLine}`
    : "whole file";

function Doc({ doc }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className={styles.doc}>
      <button
        type="button"
        className={styles.docHead}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.source}>{doc.source}</span>
        <span className={styles.where}>{where(doc)}</span>
        <ChevronIcon size={14} />
      </button>
      {Array.isArray(doc.files) && doc.files.length > 0 ? (
        <p className={styles.files}>Files: {doc.files.join(", ")}</p>
      ) : null}
      {open ? (
        <pre className={styles.text} id={id}>
          {doc.text}
        </pre>
      ) : null}
    </li>
  );
}

/**
 * "Context the model saw · 6 documents": collapsed by default; each document shows its source, its line range or
 * "whole file", the files a graph document surfaces, and its text (plain mono text, in a scroll box) when opened.
 * @param {{ context: { source: string, startLine?: number | null, endLine?: number | null, files?: string[] | null, text?: string }[] }} props
 */
export default function ContextList({ context }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const docs = Array.isArray(context) ? context : [];
  return (
    <div className={styles.wrap}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <FileIcon size={14} />
        <span>
          Context the model saw · {docs.length} {docs.length === 1 ? "document" : "documents"}
        </span>
        <ChevronIcon size={14} />
      </button>
      {open ? (
        <ul className={styles.list} id={id}>
          {docs.map((doc, i) => (
            <Doc key={`${doc.source}:${doc.startLine}:${i}`} doc={doc} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
