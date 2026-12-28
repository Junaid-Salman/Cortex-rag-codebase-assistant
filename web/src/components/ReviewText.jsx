import { Fragment } from "react";
import { parseDocument } from "../lib/markdown.js";
import styles from "./ReviewText.module.css";

/** Inline runs as React elements: text, <code>, <strong>. Never markup from the source. */
export function RichInline({ parts }) {
  return parts.map((part, i) =>
    part.type === "code" ? (
      <code key={i} className={styles.code}>
        {part.text}
      </code>
    ) : part.type === "bold" ? (
      <strong key={i}>{part.text}</strong>
    ) : (
      <Fragment key={i}>{part.text}</Fragment>
    ),
  );
}

/**
 * The manual review (Q37) as React elements: headings, paragraphs, bullets, fenced code and pipe tables with bold and
 * inline code. The page's own title is the Lab's h1, so `#` renders as h2, `##` as h3 and `###` as h4. HTML in the
 * source (an `<img onerror>`, a `<script>`) appears as literal text.
 * @param {{ text: string }} props
 */
export default function ReviewText({ text }) {
  return (
    <div className={styles.doc}>
      {parseDocument(text).map((block, i) => {
        if (block.type === "h") {
          const Tag = `h${block.level + 1}`;
          return (
            <Tag key={i} className={styles[`h${block.level}`]}>
              <RichInline parts={block.inline} />
            </Tag>
          );
        }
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
                  <RichInline parts={item} />
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "table") {
          return (
            <div key={i} className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    {block.header.map((cell, j) => (
                      <th key={j} scope="col">
                        <RichInline parts={cell} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, j) => (
                        <td key={j}>
                          <RichInline parts={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={i} className={styles.paragraph}>
            <RichInline parts={block.inline} />
          </p>
        );
      })}
    </div>
  );
}
