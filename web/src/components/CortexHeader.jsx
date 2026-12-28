import appIcon from "../assets/app-icon.svg";
import { ClockIcon } from "./icons/index.js";
import styles from "./CortexHeader.module.css";

/** Card header: the 22 px app tile, "Cortex", and optionally "answered in …". */
export default function CortexHeader({ answeredIn }) {
  return (
    <header className={styles.header}>
      <img src={appIcon} alt="" width="22" height="22" className={styles.tile} />
      <span className={styles.name}>Cortex</span>
      {answeredIn ? (
        <span className={styles.meta}>
          <ClockIcon size={14} />
          answered in {answeredIn}
        </span>
      ) : null}
    </header>
  );
}
