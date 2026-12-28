import { useState } from "react";
import Button from "./Button.jsx";
import styles from "./CommandBox.module.css";

/** `$ ollama serve` with a Copy button (`navigator.clipboard`, available on localhost). */
export default function CommandBox({ command }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(command).then(
      () => setCopied(true),
      () => {},
    );
  };
  return (
    <div className={styles.command}>
      <code>$ {command}</code>
      <Button variant="ghost" onClick={copy} aria-label={`Copy command ${command}`}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
