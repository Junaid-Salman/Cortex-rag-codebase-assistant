import { Fragment } from "react";
import { parseMarkdown } from "../lib/markdown.js";
import styles from "./AnswerText.module.css";

function Inline({ parts }) {
  return parts.map((part, i) =>
    part.type === "code" ? (
      <code key={i} className={styles.inlineCode}>
        {part.text}
      </code>
    ) : (
      <Fragment key={i}>{part.text}</Fragment>
    ),
  );
}

/**
 * Model output as text (Q16): paragraphs, bullets, `inline code` and fenced blocks; everything else, including any
 * HTML or `<script>`, appears literally. Parsed to data and rendered as React text nodes, never as markup.
 * @param {{ text: string, caret?: boolean }} props `caret` adds the blinking cursor while the answer is streaming
 */
export default function AnswerText({ text, caret = false }) {
  const blocks = parseMarkdown(text);
  return (
    <div className={styles.text}>
      {blocks.map((block, i) => {
        if (block.type === "code") {
          return (
            <pre key={i} className={styles.block}>
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={i} className={styles.list}>
              {block.items.map((item, j) => (
                <li key={j}>
                  <Inline parts={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className={styles.paragraph}>
            <Inline parts={block.inline} />
          </p>
        );
      })}
      {caret ? (
        <span className={styles.caret} aria-hidden="true">
          ▍
        </span>
      ) : null}
    </div>
  );
}
