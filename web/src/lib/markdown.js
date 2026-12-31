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

/**
 * Inline runs of the review reader: text, `code` and **bold**. Bold cannot contain code (the review's bold is short
 * defect codes such as **WL**); an unmatched marker stays literal.
 * @typedef {{ type: "text" | "code" | "bold", text: string }} RichInline
 */

/** @param {string} text @returns {RichInline[]} */
export function parseRich(text) {
  const out = [];
  for (const part of parseInline(text)) {
    if (part.type === "code") {
      out.push(part);
      continue;
    }
    let last = 0;
    for (const m of part.text.matchAll(/\*\*([^*\n]+)\*\*/g)) {
      if (m.index > last) out.push({ type: "text", text: part.text.slice(last, m.index) });
      out.push({ type: "bold", text: m[1] });
      last = m.index + m[0].length;
    }
    if (last < part.text.length) out.push({ type: "text", text: part.text.slice(last) });
  }
  return out;
}

/** Split a pipe-table row into trimmed cell strings, honouring `\|` (a leading and a trailing pipe are optional). */
function tableCells(line) {
  const cells = [];
  let cur = "";
  const trimmed = line.trim();
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (trimmed[i] === "|") {
      cells.push(cur);
      cur = "";
    } else cur += trimmed[i];
  }
  cells.push(cur);
  if (trimmed.startsWith("|")) cells.shift();
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) cells.pop();
  return cells.map((c) => c.trim());
}

const isTableRow = (line) => line.trim().startsWith("|");
const isSeparator = (line) => isTableRow(line) && tableCells(line).every((c) => /^:?-{1,}:?$/.test(c));

/**
 * The review reader (Q37): everything `parseMarkdown` knows (paragraphs, bullets, fenced code) plus headings `#` to
 * `###`, **bold** and pipe tables, with inline bold and `code` in cells and list items. The review is hard-wrapped, so
 * consecutive text lines join into one paragraph (and an indented line into its bullet) with a single space. Used only for `review.md`;
 * model answers keep `parseMarkdown`, which leaves headings, bold and tables literal. Output is data for React text
 * nodes, never markup: HTML in the source stays text.
 *
 * @typedef {{ type: "h", level: 1 | 2 | 3, inline: RichInline[] } | { type: "p", inline: RichInline[] }
 *   | { type: "ul", items: RichInline[][] } | { type: "code", text: string, lang: string }
 *   | { type: "table", header: RichInline[][], rows: RichInline[][][] }} DocBlock
 * @param {string} source
 * @returns {DocBlock[]}
 */
export function parseDocument(source) {
  const lines = String(source ?? "").split("\n");
  const blocks = [];
  let paragraph = [];
  let list = null;
  let fence = null;

  const flush = () => {
    if (paragraph.length > 0) blocks.push({ type: "p", inline: parseRich(paragraph.join(" ")) }); // soft-wrapped lines join with one space
    if (list) blocks.push({ type: "ul", items: list.map(parseRich) });
    paragraph = [];
    list = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (line.trim().startsWith("```")) {
        blocks.push({ type: "code", text: fence.lines.join("\n"), lang: fence.lang });
        fence = null;
      } else fence.lines.push(line);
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
    const heading = /^(#{1,3})\s+(.*\S)\s*$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: "h", level: heading[1].length, inline: parseRich(heading[2]) });
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      flush();
      const header = tableCells(line).map(parseRich);
      const rows = [];
      i += 2;
      while (i < lines.length && isTableRow(lines[i])) rows.push(tableCells(lines[i++]).map(parseRich));
      i -= 1; // the loop's own increment moves past the last table row
      blocks.push({ type: "table", header, rows });
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (paragraph.length > 0) flush();
      list = [...(list ?? []), bullet[1]];
    } else if (list && /^\s+\S/.test(line)) {
      list[list.length - 1] += ` ${line.trim()}`; // an indented line continues the item above it
    } else {
      if (list) flush();
      paragraph.push(line.trim());
    }
  }
  if (fence) blocks.push({ type: "code", text: fence.lines.join("\n"), lang: fence.lang });
  flush();
  return blocks;
}
