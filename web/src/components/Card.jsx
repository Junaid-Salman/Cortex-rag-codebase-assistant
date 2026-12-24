import styles from "./Card.module.css";

/** A `surface` panel with the 1 px border and 16 px radius used for repo, job and state cards. */
export default function Card({ as: Tag = "section", className = "", children, ...rest }) {
  return (
    <Tag className={`${styles.card} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}
