import styles from "./Chip.module.css";

/**
 * Citation chip: the pink focus dot plus `file.js:3-18`. A chip for a citation that failed the check passes
 * `warning` and shows the dot in the warning colour instead of pink.
 * @param {{ children: import("react").ReactNode, warning?: boolean } & import("react").ButtonHTMLAttributes<HTMLButtonElement>} props
 */
export default function Chip({ children, warning = false, type = "button", ...rest }) {
  return (
    <button type={type} className={`${styles.chip} ${warning ? styles.warning : ""}`} {...rest}>
      <span className={styles.dot} aria-hidden="true" />
      {children}
    </button>
  );
}
