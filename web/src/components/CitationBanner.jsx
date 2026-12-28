import { summarizeCheck } from "../lib/citations.js";
import styles from "./CitationBanner.module.css";
import { AlertIcon, CheckIcon } from "./icons/index.js";
import Button from "./Button.jsx";

/**
 * The citation-check bar under an answer: all good (success), outside the retrieved code (warning), files that don't
 * exist (danger), or, with no folder attached, an invitation to attach it. Renders the API's `citationCheck`, it never
 * recomputes one.
 * @param {{ citationCheck: object | null, reason?: string | null, onAttach?: () => void }} props
 */
export default function CitationBanner({ citationCheck, reason, onAttach }) {
  if (!citationCheck) {
    if (reason !== "NO_REPO_ROOT" && reason !== "REPO_NOT_FOUND") return null;
    return (
      <div className={`${styles.bar} ${styles.neutral}`} role="status">
        <AlertIcon size={16} />
        <span className={styles.text}>Attach the folder to check citations and open the code</span>
        {onAttach ? (
          <Button variant="ghost" onClick={onAttach}>
            Attach folder
          </Button>
        ) : null}
      </div>
    );
  }
  const { variant, text } = summarizeCheck(citationCheck);
  const Icon = variant === "success" ? CheckIcon : AlertIcon;
  return (
    <div className={`${styles.bar} ${styles[variant]}`} role="status" data-variant={variant}>
      <Icon size={16} />
      <span className={styles.text}>{text}</span>
    </div>
  );
}
