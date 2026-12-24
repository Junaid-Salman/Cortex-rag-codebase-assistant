/**
 * The small markdown subset used for model answers (Q16): paragraphs, bullet lists, inline `code` and fenced code
 * blocks. Anything else (headings, bold, links, tables, HTML) stays literal text. The output is plain data that React
 * renders as text nodes, so model output can never become markup.
 *
 * @typedef {{ type: "text" | "code", text: string }} Inline
 * @typedef {{ type: "p", inline: Inline[] } | { type: "ul", items: Inline[][] } | { type: "code", text: string, lang: string }} Block
 */

/** Split a line into text and `code` runs. An unmatched backtick stays literal. @returns {Inline[]} */
export function parseInline(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    if (m.index > last) parts.push({ type: "text", text: text.slice(last, m.index) });
    parts.push({ type: "code", text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ type: "text", text: text.slice(last) });
  return parts;
}

/**
 * Parse an answer (possibly still streaming: an unclosed fence is a code block that has not ended yet).
 * @param {string} source
 * @returns {Block[]}
 */
export function parseMarkdown(source) {
  const blocks = [];
  let paragraph = [];
  let list = null;
  let fence = null; // { lang, lines }

  const flush = () => {
    if (paragraph.length > 0) blocks.push({ type: "p", inline: parseInline(paragraph.join("\n")) });
    if (list) blocks.push({ type: "ul", items: list.map(parseInline) });
    paragraph = [];
    list = null;
  };

  for (const line of String(source ?? "").split("\n")) {
    if (fence) {
      if (line.trim().startsWith("```")) {
        blocks.push({ type: "code", text: fence.lines.join("\n"), lang: fence.lang });
        fence = null;
      } else {
        fence.lines.push(line);
      }
      continue;
    }
    const open = /^\s*```\s*([\w+-]*)\s*$/.exec(line);
    if (open) {
      flush();
      fence = { lang: open[1], lines: [] };
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (paragraph.length > 0) flush();
      list = [...(list ?? []), bullet[1]];
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  if (fence) blocks.push({ type: "code", text: fence.lines.join("\n"), lang: fence.lang });
  flush();
  return blocks;
}
