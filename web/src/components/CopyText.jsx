import { Fragment } from "react";
import { parseInline } from "../lib/markdown.js";
import styles from "./CopyText.module.css";

/**
 * Text from `getCopy` (or an API envelope) with `backtick spans` shown as <code>. Parsed to data and rendered as React
 * elements, never as markup, so an API message can't inject HTML. Text without backticks renders unchanged.
 * @param {{ text?: string | null }} props
 */
export default function CopyText({ text }) {
  if (typeof text !== "string" || text === "") return null;
  return parseInline(text).map((part, i) =>
    part.type === "code" ? (
      <code key={i} className={styles.code}>
        {part.text}
      </code>
    ) : (
      <Fragment key={i}>{part.text}</Fragment>
    ),
  );
}
