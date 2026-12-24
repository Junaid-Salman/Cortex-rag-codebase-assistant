import { useHealth } from "../state/useHealth.js";
import styles from "./HealthPill.module.css";

const MODELS = ["llama3.1:8b", "nomic-embed-text"];

/**
 * Always-visible health: Ollama, both models, Supabase. Grey when the API itself cannot be reached. Clicking
 * re-probes right away.
 */
export default function HealthPill() {
  const { status, data, refresh } = useHealth();
  const unknown = status !== "ok" || !data; // loading, or the API itself is unreachable
  const items = [
    { label: "Ollama", up: unknown ? null : Boolean(data.ollama?.up) },
    ...MODELS.map((model) => ({ label: model, up: unknown ? null : Boolean(data.ollama?.models?.[model]) })),
    { label: "Supabase", up: unknown ? null : Boolean(data.supabase?.up) },
  ];
  const word = (up) => (up === null ? "unknown" : up ? "up" : "down");

  return (
    <button type="button" className={styles.pill} onClick={refresh} title="Check again">
      {status === "unreachable" ? <span className={styles.offline}>API offline</span> : null}
      <ul className={styles.list} aria-label="Health">
        {items.map(({ label, up }) => (
          <li key={label} className={styles.item} data-state={word(up)}>
            <span className={styles.dot} aria-hidden="true" />
            {label}
            <span className="visually-hidden">: {word(up)}</span>
          </li>
        ))}
      </ul>
    </button>
  );
}
