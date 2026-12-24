import { useState } from "react";
import { describeAskError } from "../lib/askErrors.js";
import { buildChips } from "../lib/citations.js";
import { formatAgo, formatClock, formatElapsed } from "../lib/format.js";
import { recallAsk } from "../lib/history.js";
import { useNow } from "../lib/useNow.js";
import AnswerText from "./AnswerText.jsx";
import Button from "./Button.jsx";
import Card from "./Card.jsx";
import Chip from "./Chip.jsx";
import CortexHeader from "./CortexHeader.jsx";
import { RefreshIcon, StopIcon } from "./icons/index.js";
import LensSpinner from "./LensSpinner.jsx";
import SourcesPanel from "./SourcesPanel.jsx";
import StatusBanner from "./StatusBanner.jsx";
import styles from "./Message.module.css";

/** `$ ollama serve` with a Copy button. */
function CommandBox({ command }) {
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
      <Button variant="ghost" onClick={copy}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

/**
 * The Cortex card for a question that has not finished with an answer: searching, reading, writing, stopping,
 * stopped, busy, failed or lost (the states of `06-states.png`). Finished answers use AnsweredCard.
 *
 * `actions` carries every button's handler so this component owns no state of the ask itself:
 * stop, askAgain, edit, retry, checkHealth, waitForIdle, cancelWait, stopOther, checkAgain.
 * @param {{ state: object, actions: Record<string, Function>, queued: object | null, otherAsk: object | null,
 *   checked: boolean, onOpen?: Function }} props
 */
export default function Message({ state, actions, queued, otherAsk, checked, onOpen }) {
  const { status, sources, warnings, answer, error, startedAt } = state;
  const active = ["retrieving", "waiting", "streaming", "cancelling"].includes(status);
  const now = useNow(active);
  const elapsedMs = now - (startedAt ?? now);
  const sourceCount = sources.length;
  const sourceWord = `${sourceCount} ${sourceCount === 1 ? "source" : "sources"}`;
  const chips = buildChips({ citationCheck: null, sources });

  if (status === "retrieving") {
    return (
      <Card className={styles.card} aria-busy="true">
        <div className={styles.statusRow}>
          <LensSpinner />
          <span className={styles.statusText}>Looking through the code…</span>
          <span className={styles.meta}>{formatClock(elapsedMs)}</span>
          <Button variant="secondary" icon={<StopIcon size={16} />} onClick={actions.stop}>
            Stop
          </Button>
        </div>
        <div className={styles.skeleton} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </Card>
    );
  }

  if (status === "waiting" || status === "streaming" || status === "cancelling") {
    const label =
      status === "cancelling"
        ? "Stopping…"
        : status === "waiting"
          ? `Reading ${sourceCount} ${sourceCount === 1 ? "source" : "sources"}…`
          : "Writing the answer…";
    return (
      <Card className={styles.card} aria-busy="true">
        <div className={styles.statusRow}>
          <LensSpinner />
          <span className={styles.statusText}>{label}</span>
          <span className={styles.meta}>
            {formatElapsed(elapsedMs)} · {sourceWord}
          </span>
          <Button
            variant="secondary"
            icon={<StopIcon size={16} />}
            onClick={actions.stop}
            disabled={status === "cancelling"}
          >
            Stop
          </Button>
        </div>
        {status === "waiting" ? (
          <>
            <p className={styles.hint}>
              The model is reading the code before it writes. On this computer that can take a minute or two — the
              sources are ready to explore meanwhile.
            </p>
            <div className={styles.chips}>
              {chips.map((chip) => (
                <Chip key={chip.key} title={chip.title} onClick={() => onOpen?.(chip)}>
                  {chip.label}
                </Chip>
              ))}
            </div>
          </>
        ) : (
          <AnswerText text={answer} caret={status === "streaming"} />
        )}
      </Card>
    );
  }

  if (status === "cancelled") {
    return (
      <Card className={styles.card}>
        <CortexHeader />
        <StatusBanner tone="warning" icon="stop" title="You stopped this answer">
          <p>
            Cortex is ready for a new question. Ollama may stay busy for up to a minute while it finishes its current
            step.
            {sourceCount > 0
              ? ` The ${sourceWord} it found ${sourceCount === 1 ? "is" : "are"} still listed below.`
              : ""}
          </p>
        </StatusBanner>
        {answer ? <AnswerText text={answer} /> : null}
        <div className={styles.actions}>
          <Button icon={<RefreshIcon size={16} />} onClick={actions.askAgain}>
            Ask again
          </Button>
          <Button variant="ghost" onClick={actions.edit}>
            Edit question
          </Button>
        </div>
        <SourcesPanel sources={sources} warnings={warnings} onSelect={onOpen} />
      </Card>
    );
  }

  if (status === "busy") {
    if (state.finishing) {
      return (
        <Card className={styles.card}>
          <StatusBanner tone="warning" icon="clock" title="Finishing the stopped question">
            <p>
              Your last question is still wrapping up on the server. This takes a few seconds, then you can ask again.
            </p>
          </StatusBanner>
          <div className={styles.actions}>
            <Button icon={<RefreshIcon size={16} />} onClick={actions.askAgain}>
              Try again
            </Button>
          </div>
        </Card>
      );
    }
    const details = error?.details ?? {};
    const quoted = details.askId ? recallAsk(details.askId) : null;
    const ago = formatAgo(details.startedAt);
    return (
      <Card className={styles.card}>
        <StatusBanner tone="warning" icon="clock" title="Another question is being answered">
          <p>
            Cortex answers one question at a time.
            {quoted ? ` “${quoted}”` : " A question"} started {ago || "a moment ago"}
            {details.tag ? ` on ${details.tag}` : ""}.
          </p>
        </StatusBanner>
        {queued ? (
          <div className={styles.actions}>
            <span className={styles.hint}>Waiting for it to finish — your question will be sent automatically.</span>
            <Button variant="secondary" onClick={actions.cancelWait}>
              Cancel waiting
            </Button>
          </div>
        ) : (
          <div className={styles.actions}>
            <Button variant="secondary" onClick={actions.waitForIdle}>
              Wait for it
            </Button>
            {details.askId ? (
              <Button variant="ghost" onClick={() => actions.stopOther(details.askId)}>
                Stop that one
              </Button>
            ) : null}
          </div>
        )}
      </Card>
    );
  }

  if (status === "lost") {
    return (
      <Card className={styles.card}>
        <StatusBanner tone="warning" icon="alert" title="Lost contact with Cortex">
          <p>No news from the API for a minute. The answer may still be running on the server.</p>
        </StatusBanner>
        <div className={styles.actions}>
          {!checked ? (
            <Button variant="secondary" icon={<RefreshIcon size={16} />} onClick={actions.checkAgain}>
              Check again
            </Button>
          ) : otherAsk ? (
            <>
              <span className={styles.hint}>A question is still running.</span>
              <Button variant="ghost" onClick={() => actions.stopOther(otherAsk.askId)}>
                Stop that one
              </Button>
            </>
          ) : (
            <Button icon={<RefreshIcon size={16} />} onClick={actions.askAgain}>
              Ask again
            </Button>
          )}
        </div>
      </Card>
    );
  }

  if (status === "error") {
    const copy = describeAskError(error);
    return (
      <Card className={styles.card}>
        <StatusBanner tone={copy.tone} icon="alert" title={copy.title} role="alert">
          {copy.body ? <p>{copy.body}</p> : null}
        </StatusBanner>
        {copy.command ? <CommandBox command={copy.command} /> : null}
        <div className={styles.actions}>
          {copy.checkHealth ? (
            <Button variant="secondary" icon={<RefreshIcon size={16} />} onClick={actions.checkHealth}>
              Check again
            </Button>
          ) : null}
          <Button variant={copy.checkHealth ? "ghost" : "primary"} onClick={actions.retry}>
            Try again
          </Button>
          <Button variant="ghost" onClick={actions.edit}>
            Edit question
          </Button>
        </div>
        {sourceCount > 0 ? <SourcesPanel sources={sources} warnings={warnings} onSelect={onOpen} /> : null}
      </Card>
    );
  }

  return null;
}
