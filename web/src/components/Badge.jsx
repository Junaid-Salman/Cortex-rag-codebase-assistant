import styles from "./Badge.module.css";

/**
 * Small mono label. `vector` and `graph` tag where a source came from (`vector #1`); `neutral` is a plain note.
 * @param {{ variant?: "vector" | "graph" | "neutral", children: import("react").ReactNode }} props
 */
export default function Badge({ variant = "neutral", children }) {
  return <span className={`${styles.badge} ${styles[variant]}`}>{children}</span>;
}
