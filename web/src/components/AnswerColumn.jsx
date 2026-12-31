import { buildChips } from "../lib/citations.js";
import { answerSetLabel, chipLabel, summarizeEvalCheck } from "../lib/labData.js";
import AnswerText from "./AnswerText.jsx";
import Card from "./Card.jsx";
import ContextList from "./ContextList.jsx";
import FileChip from "./FileChip.jsx";
import { AlertIcon, CheckIcon, ClockIcon, SearchIcon } from "./icons/index.js";
import styles from "./AnswerColumn.module.css";

const BAR_ICON = { success: CheckIcon, warning: AlertIcon, danger: AlertIcon, muted: SearchIcon };

/** The Lab's check bar under an answer: neutral for the legacy prompt and an unavailable check, else by severity. */
function CheckBar({ check, promptVersion }) {
  const { text, tone } = summarizeEvalCheck(check, promptVersion);
  const Icon = BAR_ICON[tone];
  return (
    <p className={styles.bar} data-tone={tone}>
      <Icon size={16} />
      <span>{text}</span>
    </p>
  );
}

/**
 * One saved answer to the question, from one answer set: label (Q35), time, the full answer text (Q45), the cited
 * files, the check bar and the context the model saw. `answer` is one entry of `GET /eval/answers/:id`.
 * @param {{ meta: { id: string, promptVersion?: string }, answer: { seconds?: number, answer: string, context?: object[],
 *   citationCheck?: object | null }, ask?: { status: string, open: () => void } | null }} props
 */
export default function AnswerColumn({ meta, answer, ask }) {
  const label = answerSetLabel(meta);
  const chips = buildChips({ citationCheck: answer.citationCheck ?? null });
  return (
    <Card className={styles.card} as="article" aria-label={label.title}>
      <header className={styles.head}>
        <div className={styles.titles}>
          <h3 className={styles.title}>{label.title}</h3>
          <p className={styles.subtitle}>{label.subtitle}</p>
        </div>
        {Number.isFinite(answer.seconds) ? (
          <span className={styles.time}>
            <ClockIcon size={14} />
            {Math.round(answer.seconds)} s
          </span>
        ) : null}
      </header>
      <AnswerText text={answer.answer ?? ""} />
      {chips.length > 0 ? (
        <div className={styles.chips}>
          {chips.map((chip) => (
            <FileChip
              key={chip.key}
              file={chip.file}
              label={chipLabel(chip)}
              warning={chip.warning}
              openable={chip.openable}
              ask={ask}
            />
          ))}
        </div>
      ) : null}
      <CheckBar check={answer.citationCheck ?? null} promptVersion={meta.promptVersion} />
      <ContextList context={answer.context} />
    </Card>
  );
}
