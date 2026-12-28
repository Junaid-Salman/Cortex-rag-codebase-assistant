import AskLink from "./AskLink.jsx";
import styles from "./FileChip.module.css";

/**
 * A cited or expected file: a label pill in the citation-chip look (pink dot, amber for a failing citation) with its
 * "Open in Ask" link beside it. The pill is plain text, not a button: the link is the action (Q41).
 * @param {{ file: string, label: string, warning?: boolean, openable?: boolean, ask?: { status: string, open: () => void } | null }} props
 */
export default function FileChip({ file, label, warning = false, openable = true, ask }) {
  return (
    <span className={styles.wrap}>
      <span className={`${styles.chip} ${warning ? styles.warning : ""}`} title={file}>
        <span className={styles.dot} aria-hidden="true" />
        {label}
      </span>
      {openable ? <AskLink ask={ask} file={file} /> : null}
    </span>
  );
}
