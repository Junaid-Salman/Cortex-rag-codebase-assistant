import Button from "./Button.jsx";
import LabTabs from "./LabTabs.jsx";
import { RefreshIcon } from "./icons/index.js";
import styles from "./TopBar.module.css";
import labStyles from "./LabTopBar.module.css";

/**
 * The Lab's own top bar (Q49): title, the three view links on every view, a slot for the current view's controls and
 * "Reload data". No health pill (Q40): the global ApiBanner above already reports a stopped API.
 * @param {{ view: "retrieval" | "answers" | "review", answersHref?: string, onReload: () => void,
 *   children?: import("react").ReactNode }} props
 */
export default function LabTopBar({ view, answersHref, onReload, children }) {
  return (
    <header className={styles.bar}>
      <h1 className={styles.title}>Lab</h1>
      <LabTabs view={view} answersHref={answersHref} />
      <div className={styles.spacer} />
      <div className={labStyles.controls}>{children}</div>
      <Button variant="ghost" className={labStyles.reload} icon={<RefreshIcon size={16} />} onClick={onReload}>
        Reload data
      </Button>
    </header>
  );
}
