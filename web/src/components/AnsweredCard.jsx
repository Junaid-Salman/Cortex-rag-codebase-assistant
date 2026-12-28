import { buildChips } from "../lib/citations.js";
import { formatSeconds } from "../lib/format.js";
import AnswerText from "./AnswerText.jsx";
import Card from "./Card.jsx";
import Chip from "./Chip.jsx";
import CitationBanner from "./CitationBanner.jsx";
import CortexHeader from "./CortexHeader.jsx";
import { AlertIcon } from "./icons/index.js";
import SourcesPanel from "./SourcesPanel.jsx";
import styles from "./AnsweredCard.module.css";

/**
 * A finished answer: text, citation chips, the citation-check bar, notes about the index and the sources panel.
 * @param {{ exchange: { answer: string, seconds: number | null, sources: object[], warnings?: string[], citationCheck: object | null, reason?: string | null },
 *   onOpen?: (selection: { file: string, start: number | null, end: number | null }) => void, onAttach?: () => void }} props
 */
export default function AnsweredCard({ exchange, onOpen, onAttach }) {
  const { answer, seconds, sources, warnings = [], citationCheck, reason } = exchange;
  const chips = buildChips({ citationCheck, sources });
  // Every valid cited range in this answer for the same file is highlighted in the viewer, not just the clicked one.
  const open = (selection) => {
    const ranges = chips
      .filter((c) => c.file === selection.file && c.start !== null && !c.warning)
      .map((c) => ({ start: c.start, end: c.end }));
    onOpen?.({ ...selection, ranges });
  };
  return (
    <Card className={styles.card}>
      <CortexHeader answeredIn={typeof seconds === "number" ? formatSeconds(seconds) : null} />
      <AnswerText text={answer} />
      {warnings.includes("PARTIAL_INDEX") ? (
        <p className={styles.warning}>
          <AlertIcon size={14} />
          This index is incomplete — re-index it on Repos
        </p>
      ) : null}
      {chips.length > 0 ? (
        <div className={styles.chips} role="group" aria-label="Citations">
          {chips.map((chip) => (
            <Chip
              key={chip.key}
              warning={chip.warning}
              title={chip.title}
              disabled={!chip.openable}
              onClick={() => open({ file: chip.file, start: chip.start, end: chip.end })}
            >
              {chip.label}
            </Chip>
          ))}
        </div>
      ) : null}
      <CitationBanner citationCheck={citationCheck} reason={reason} onAttach={onAttach} />
      <SourcesPanel sources={sources} warnings={warnings} onSelect={open} />
    </Card>
  );
}
