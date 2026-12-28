import { useId } from "react";
import styles from "./Field.module.css";

/**
 * Label + input + helper or error text, as in the design: label Inter Medium 13, input mono 13, helper Inter 12.
 * @param {{ label: string, helper?: string, error?: string | null, mono?: boolean } & import("react").InputHTMLAttributes<HTMLInputElement>} props
 */
export default function Field({ label, helper, error, mono = true, ...input }) {
  const id = useId();
  const note = error || helper;
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        className={`${styles.input} ${mono ? styles.mono : ""}`}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        {...input}
      />
      {note ? (
        <p id={`${id}-note`} className={error ? styles.error : styles.helper}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
