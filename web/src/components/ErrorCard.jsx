import { getCopy } from "../lib/errorCopy.js";
import CopyText from "./CopyText.jsx";
import CommandBox from "./CommandBox.jsx";
import StatusBanner from "./StatusBanner.jsx";
import styles from "./ErrorCard.module.css";

/**
 * An API failure in Cortex's words: a banner (title + body), the command to run when there is one, and the actions
 * the call site passes in (Try again, Check again, ...). Copy comes from `getCopy`, so unknown codes still show the
 * API's own message and hint.
 * @param {{ error: { code?: string, message?: string, hint?: string | null, details?: object | null },
 *   context?: "ask" | "attach" | "index" | "file" | "job" | "eval" | "review" | "default", children?: import("react").ReactNode }} props
 */
export default function ErrorCard({ error, context = "default", children }) {
  const copy = getCopy(error?.code, context, error);
  const icon = copy.tone === "warning" && error?.code === "BUSY" ? "clock" : "alert";
  return (
    <div className={styles.card}>
      <StatusBanner tone={copy.tone} icon={icon} title={copy.title} role="alert">
        {copy.body ? (
          <p>
            <CopyText text={copy.body} />
          </p>
        ) : null}
      </StatusBanner>
      {copy.command ? <CommandBox command={copy.command} /> : null}
      {children ? <div className={styles.actions}>{children}</div> : null}
    </div>
  );
}
