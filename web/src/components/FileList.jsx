import { useEffect, useState } from "react";
import { listFiles } from "../api/endpoints.js";
import { getCopy } from "../lib/errorCopy.js";
import CopyText from "./CopyText.jsx";
import Button from "./Button.jsx";
import { FileIcon, PlusIcon } from "./icons/index.js";
import StateCard from "./StateCard.jsx";
import styles from "./FileList.module.css";

/**
 * The files the indexer considers for a tag, with a filter box (Q28). Shown in the code-viewer column until a file is
 * picked. Needs a registered folder; without one it offers to attach it.
 * @param {{ tag: string, onPick: (selection: { file: string, start: null, end: null }) => void, onAttach?: () => void }} props
 */
export default function FileList({ tag, onPick, onAttach }) {
  const [result, setResult] = useState({ tag: null });
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let alive = true;
    listFiles(tag)
      .then(({ files }) => {
        if (alive) setResult({ tag, files: Array.isArray(files) ? files : [] });
      })
      .catch((error) => {
        if (alive) setResult({ tag, error });
      });
    return () => {
      alive = false;
    };
  }, [tag]);

  if (result.tag !== tag) return <div className={styles.loading} aria-busy="true" />;

  if (result.error) {
    const noRoot = result.error.code === "NO_REPO_ROOT";
    return (
      <div className={styles.wrap}>
        <StateCard
          icon={<FileIcon size={36} />}
          title={noRoot ? "Attach the folder to see the code" : "Couldn't list the files"}
          actions={
            noRoot && onAttach ? (
              <Button icon={<PlusIcon size={16} />} onClick={onAttach}>
                Attach folder
              </Button>
            ) : null
          }
        >
          {noRoot ? (
            "Answers still work. To browse files, tell Cortex where this repo lives on this computer."
          ) : (
            <CopyText text={getCopy(result.error.code, "file", result.error).body} />
          )}
        </StateCard>
      </div>
    );
  }

  const needle = filter.trim().toLowerCase();
  const shown = needle ? result.files.filter((f) => f.toLowerCase().includes(needle)) : result.files;

  return (
    <div className={styles.list}>
      <div className={styles.filter}>
        <label className="visually-hidden" htmlFor="file-filter">
          Filter files
        </label>
        <input
          id="file-filter"
          className={styles.input}
          type="search"
          placeholder="Filter files…"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <span className={styles.count}>
          {shown.length} of {result.files.length}
        </span>
      </div>
      <ul className={styles.items}>
        {shown.map((file) => (
          <li key={file}>
            <button type="button" className={styles.item} onClick={() => onPick({ file, start: null, end: null })}>
              {file}
            </button>
          </li>
        ))}
        {shown.length === 0 ? <li className={styles.none}>No files match.</li> : null}
      </ul>
    </div>
  );
}
