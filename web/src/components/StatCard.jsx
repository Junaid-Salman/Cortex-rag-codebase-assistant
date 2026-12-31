import Card from "./Card.jsx";
import styles from "./StatCard.module.css";

/**
 * One headline number of the hybrid config with its change against naive (Figma stat card) and, when a run is being
 * compared, a second line against that run (Q32). Text is already formatted by `labData`.
 * @param {{ label: string, value: string, delta?: { text: string, tone: "success" | "danger" | "muted" } | null,
 *   compare?: { text: string, tone: "success" | "danger" | "muted" } | null, compareLabel?: string }} props
 */
export default function StatCard({ label, value, delta, compare, compareLabel }) {
  return (
    <Card className={styles.card} as="article" aria-label={label}>
      <p className={styles.label}>{label}</p>
      <p className={styles.value}>{value}</p>
      {delta ? (
        <p className={styles.delta} data-tone={delta.tone}>
          {delta.text.startsWith("same as") ? delta.text : `${delta.text} vs naive`}
        </p>
      ) : null}
      {compare ? (
        <p className={styles.delta} data-tone={compare.tone}>
          vs {compareLabel}: {compare.text}
        </p>
      ) : null}
    </Card>
  );
}
