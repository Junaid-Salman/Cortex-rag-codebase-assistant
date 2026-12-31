import { ASK_LINK_TIPS } from "../state/useOpenInAsk.js";
import styles from "./AskLink.module.css";

/**
 * "Open in Ask" for one repo path (Q41): a link to `#/ask?tag=<tag>&file=<path>` when ready (the tag in the URL makes a
 * middle-click, a copied link or a reload open the file in the right repo; a plain click also selects it at once), a disabled note with its reason
 * while the index is not ready or an answer runs elsewhere, and nothing when the repo has no registered folder.
 * `ask` comes from `useOpenInAsk`.
 * @param {{ ask?: { status: string, tag?: string | null, open: () => void } | null, file: string }} props
 */
export default function AskLink({ ask, file }) {
  if (!ask || ask.status === "hidden") return null;
  if (ask.status !== "ready") {
    return (
      <span className={styles.link} aria-disabled="true" title={ASK_LINK_TIPS[ask.status]}>
        Open in Ask
      </span>
    );
  }
  return (
    <a
      className={styles.link}
      href={`#/ask?${ask.tag ? `tag=${encodeURIComponent(ask.tag)}&` : ""}file=${encodeURIComponent(file)}`}
      title={ASK_LINK_TIPS.ready}
      aria-label={`Open ${file} in Ask`}
      onClick={ask.open}
    >
      Open in Ask
    </a>
  );
}
