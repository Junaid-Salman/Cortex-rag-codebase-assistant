import Card from "./Card.jsx";
import { ChatIcon } from "./icons/index.js";
import styles from "./Suggestions.module.css";

/**
 * First-question card (Q23): a few starters. Clicking one fills the composer, it never sends.
 * @param {{ tag: string, suggestions: string[], onPick: (text: string) => void }} props
 */
export default function Suggestions({ tag, suggestions, onPick }) {
  return (
    <Card className={styles.card}>
      <h2 className={styles.title}>What would you like to know about {tag}?</h2>
      <p className={styles.lead}>Try one of these:</p>
      <ul className={styles.list}>
        {suggestions.map((text) => (
          <li key={text}>
            <button type="button" className={styles.row} onClick={() => onPick(text)}>
              <ChatIcon size={16} />
              {text}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
