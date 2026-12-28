import { useState } from "react";
import appIcon from "../assets/app-icon.svg";
import { useAsk } from "../state/useAsk.js";
import { ChatIcon, FlaskIcon, FolderIcon } from "./icons/index.js";
import ThemeToggle from "./ThemeToggle.jsx";
import styles from "./Rail.module.css";

const LAB_TIP = "Lab arrives in the next update";

/**
 * Left rail: app tile, Repos / Ask / Lab, theme toggle. Lab is shown but disabled (Q25): focusable, `aria-disabled`,
 * not a link, tooltip on hover and focus. The Ask item carries a small lens dot while an answer is in progress.
 * @param {{ route: "repos" | "ask" }} props
 */
export default function Rail({ route }) {
  const { isAnswering } = useAsk();
  const [showTip, setShowTip] = useState(false);

  return (
    <nav className={styles.rail} aria-label="Main">
      <img className={styles.tile} src={appIcon} alt="Cortex" width="40" height="40" />
      <a
        href="#/repos"
        className={styles.item}
        aria-current={route === "repos" ? "page" : undefined}
        data-active={route === "repos"}
      >
        <FolderIcon size={22} />
        <span>Repos</span>
      </a>
      <a
        href="#/ask"
        className={styles.item}
        aria-current={route === "ask" ? "page" : undefined}
        data-active={route === "ask"}
      >
        <span className={styles.iconWrap}>
          <ChatIcon size={22} />
          {isAnswering ? <span className={styles.answering} role="status" aria-label="Answering" /> : null}
        </span>
        <span>Ask</span>
      </a>
      <div className={styles.labWrap}>
        <span
          className={`${styles.item} ${styles.disabled}`}
          role="link"
          aria-disabled="true"
          tabIndex={0}
          aria-describedby={showTip ? "lab-tip" : undefined}
          onFocus={() => setShowTip(true)}
          onBlur={() => setShowTip(false)}
          onMouseEnter={() => setShowTip(true)}
          onMouseLeave={() => setShowTip(false)}
        >
          <FlaskIcon size={22} />
          <span>Lab</span>
        </span>
        {showTip ? (
          <span id="lab-tip" role="tooltip" className={styles.tooltip}>
            {LAB_TIP}
          </span>
        ) : null}
      </div>
      <div className={styles.bottom}>
        <ThemeToggle />
      </div>
    </nav>
  );
}
