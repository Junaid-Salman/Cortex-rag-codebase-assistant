import { useState } from "react";
import Button from "./Button.jsx";
import Dialog from "./Dialog.jsx";
import Field from "./Field.jsx";
import styles from "./TypedConfirm.module.css";

/**
 * Destructive confirmation: the danger button stays disabled until the typed text equals `tag` exactly (case and
 * whitespace sensitive), and `onConfirm` is only ever called from that state. Nothing else in the app sends `replace`.
 * @param {{ title: string, tag: string, confirmLabel: string, onConfirm: () => void, onCancel: () => void,
 *   busy?: boolean, error?: string | null, children?: import("react").ReactNode }} props
 */
export default function TypedConfirm({
  title,
  tag,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
  error = null,
  children,
}) {
  const [typed, setTyped] = useState("");
  const matches = typed === tag;

  const submit = (event) => {
    event.preventDefault();
    if (matches && !busy) onConfirm(); // re-checked here so Enter in the field cannot bypass the disabled button
  };

  return (
    <Dialog title={title} onClose={onCancel}>
      <form className={styles.form} onSubmit={submit}>
        {children ? <div className={styles.body}>{children}</div> : null}
        <Field
          label={`Type ${tag} to confirm`}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          data-autofocus=""
          error={error}
        />
        <div className={styles.actions}>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="danger-solid" disabled={!matches || busy}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
