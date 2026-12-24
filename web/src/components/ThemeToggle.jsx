import { useEffect, useState } from "react";
import styles from "./ThemeToggle.module.css";

const KEY = "cortex.theme";

const readTheme = () => {
  try {
    return globalThis.localStorage?.getItem(KEY) === "dark" ? "dark" : "light"; // light by default, not the OS setting
  } catch {
    return "light";
  }
};

/** Global light/dark switch at the bottom of the rail (Q26). Sets `data-theme` on <html> and remembers the choice. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Storage blocked: the theme just lasts for this session.
    }
  }, [theme]);

  const dark = theme === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      className={styles.toggle}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      <span className={styles.track} aria-hidden="true">
        <span className={styles.thumb} />
      </span>
      <span className={styles.label}>{dark ? "Dark" : "Light"}</span>
    </button>
  );
}
