import appIcon from "../assets/app-icon.svg";
import { useAsk } from "../state/useAsk.js";
import { ChatIcon, FlaskIcon, FolderIcon } from "./icons/index.js";
import ThemeToggle from "./ThemeToggle.jsx";
import styles from "./Rail.module.css";

/**
 * Left rail: app tile, Repos / Ask / Lab, theme toggle. All three are links; the Ask item carries a small lens dot while an answer is in progress.
 * @param {{ route: "repos" | "ask" | "lab" }} props
 */
export default function Rail({ route }) {
  const { isAnswering } = useAsk();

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
      <a
        href="#/lab"
        className={styles.item}
        aria-current={route === "lab" ? "page" : undefined}
        data-active={route === "lab"}
      >
        <FlaskIcon size={22} />
        <span>Lab</span>
      </a>
      <div className={styles.bottom}>
        <ThemeToggle />
      </div>
    </nav>
  );
}
