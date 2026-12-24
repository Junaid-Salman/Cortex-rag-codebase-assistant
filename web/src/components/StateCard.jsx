import Card from "./Card.jsx";
import styles from "./StateCard.module.css";

/**
 * The centred card used for empty, busy and error states: optional icon, a title, a body and a row of actions.
 * @param {{ icon?: import("react").ReactNode, title: string, children?: import("react").ReactNode, actions?: import("react").ReactNode, role?: string }} props
 */
export default function StateCard({ icon, title, children, actions, role }) {
  return (
    <Card className={styles.state} role={role}>
      {icon ? <div className={styles.icon}>{icon}</div> : null}
      <h2 className={styles.title}>{title}</h2>
      {children ? <div className={styles.body}>{children}</div> : null}
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </Card>
  );
}
