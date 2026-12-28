import { MAX_QUESTION } from "../lib/limits.js";
import Button from "./Button.jsx";
import { ChevronIcon, SendIcon } from "./icons/index.js";
import styles from "./Composer.module.css";

const COUNTER_FROM = 1800;

/**
 * The question box. Ctrl/Cmd+Enter sends. `disabledReason`, when set, disables typing and sending and is shown as
 * the placeholder; `busy` (an answer is running) only disables sending.
 * @param {{ tag: string | null, value: string, onChange: (v: string) => void, onSubmit: () => void,
 *   promptVersion: "cited" | "legacy", onPromptChange: (v: "cited" | "legacy") => void, busy?: boolean,
 *   disabledReason?: string | null, inputRef?: import("react").Ref<HTMLTextAreaElement> }} props
 */
export default function Composer({
  tag,
  value,
  onChange,
  onSubmit,
  promptVersion,
  onPromptChange,
  busy = false,
  disabledReason = null,
  inputRef,
}) {
  const trimmed = value.trim();
  const tooLong = value.length > MAX_QUESTION;
  const canSend = !busy && !disabledReason && trimmed.length > 0 && !tooLong;

  const onKeyDown = (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (canSend) onSubmit();
    }
  };

  return (
    <div className={styles.composer}>
      <label className="visually-hidden" htmlFor="ask-question">
        Question
      </label>
      <textarea
        id="ask-question"
        ref={inputRef}
        className={styles.input}
        rows={2}
        value={value}
        disabled={Boolean(disabledReason)}
        placeholder={disabledReason ?? `Ask anything about ${tag}…`}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className={styles.actions}>
        <label className={styles.select}>
          <span className="visually-hidden">Prompt</span>
          <select value={promptVersion} onChange={(event) => onPromptChange(event.target.value)}>
            <option value="cited">Cited answers</option>
            <option value="legacy">Legacy prompt (baseline)</option>
          </select>
          <ChevronIcon size={14} />
        </label>
        <span className={styles.spacer} />
        {value.length >= COUNTER_FROM ? (
          <span className={styles.counter} data-over={tooLong}>
            {value.length}/{MAX_QUESTION}
          </span>
        ) : null}
        <span className={styles.hint}>Answers take 1–8 min here</span>
        <Button icon={<SendIcon size={16} />} disabled={!canSend} onClick={onSubmit}>
          Ask
        </Button>
      </div>
    </div>
  );
}
