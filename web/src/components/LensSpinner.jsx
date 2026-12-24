import styles from "./LensSpinner.module.css";

/**
 * The "thinking" lens: a violet ring with a pink dot that travels around it. Static under reduced motion (the text
 * beside it still says what is happening), so it carries no label of its own.
 */
export default function LensSpinner({ size = 20 }) {
  return (
    <span className={styles.lens} style={{ width: size, height: size }} aria-hidden="true">
      <span className={styles.orbit}>
        <span className={styles.dot} />
      </span>
    </span>
  );
}
