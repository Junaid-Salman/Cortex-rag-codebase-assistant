import { AlertIcon, CheckIcon, ClockIcon, RefreshIcon, StopIcon } from "./icons/index.js";
import styles from "./StatusBanner.module.css";

const ICONS = { alert: AlertIcon, check: CheckIcon, clock: ClockIcon, refresh: RefreshIcon, stop: StopIcon };

/**
 * Banner from the design: icon, a title in the status colour and a body. `tone` picks the fill.
 * @param {{ tone: "warning" | "danger" | "success" | "neutral", icon?: keyof typeof ICONS, title: string, children?: import("react").ReactNode, role?: string }} props
 */
export default function StatusBanner({ tone, icon = "alert", title, children, role = "status" }) {
  const Icon = ICONS[icon];
  return (
    <div className={`${styles.banner} ${styles[tone]}`} role={role}>
      <Icon size={18} />
      <div className={styles.content}>
        <p className={styles.title}>{title}</p>
        {children ? <div className={styles.body}>{children}</div> : null}
      </div>
    </div>
  );
}
