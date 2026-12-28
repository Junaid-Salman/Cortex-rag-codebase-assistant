import styles from "./UserBubble.module.css";

/** The question, right-aligned in a primary-coloured bubble. */
export default function UserBubble({ children }) {
  return <p className={styles.bubble}>{children}</p>;
}
