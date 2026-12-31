import { getCopy } from "../lib/errorCopy.js";
import { useHealth } from "../state/useHealth.js";
import Button from "./Button.jsx";
import CopyText from "./CopyText.jsx";
import CommandBox from "./CommandBox.jsx";
import { RefreshIcon } from "./icons/index.js";
import StatusBanner from "./StatusBanner.jsx";
import styles from "./ApiBanner.module.css";

/**
 * Full-width banner above everything when the API cannot be used at all: not running (`API_UNREACHABLE`), or
 * running but refusing this page's address (`FORBIDDEN_HOST` / `FORBIDDEN_ORIGIN`, which happens when
 * `CORTEX_ALLOWED_ORIGINS` replaces the defaults). Renders nothing while the API answers.
 */
export default function ApiBanner() {
  const { status, error, refresh } = useHealth();
  if (status !== "unreachable") return null;
  const code = error === "FORBIDDEN_HOST" || error === "FORBIDDEN_ORIGIN" ? error : "API_UNREACHABLE";
  const copy = getCopy(code);
  return (
    <div className={styles.banner}>
      <StatusBanner tone="danger" icon="alert" title={copy.title} role="alert">
        <p>
          <CopyText text={copy.body} />
        </p>
      </StatusBanner>
      {copy.command ? <CommandBox command={copy.command} /> : null}
      <Button variant="secondary" icon={<RefreshIcon size={16} />} onClick={refresh}>
        Check again
      </Button>
    </div>
  );
}
