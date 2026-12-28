// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { parseInline, parseMarkdown } from "./markdown.js";

test("paragraphs split on blank lines and keep single newlines", () => {
  assert.deepEqual(parseMarkdown("one\ntwo\n\nthree"), [
    { type: "p", inline: [{ type: "text", text: "one\ntwo" }] },
    { type: "p", inline: [{ type: "text", text: "three" }] },
  ]);
});

test("bullet lists with - and *", () => {
  assert.deepEqual(parseMarkdown("- a\n* b with `x`\n\nafter"), [
    {
      type: "ul",
      items: [
        [{ type: "text", text: "a" }],
        [
          { type: "text", text: "b with " },
          { type: "code", text: "x" },
        ],
      ],
    },
    { type: "p", inline: [{ type: "text", text: "after" }] },
  ]);
});

test("inline code; an unmatched backtick stays literal", () => {
  assert.deepEqual(parseInline("call `foo()` now"), [
    { type: "text", text: "call " },
    { type: "code", text: "foo()" },
    { type: "text", text: " now" },
  ]);
  assert.deepEqual(parseInline("odd ` tick"), [{ type: "text", text: "odd ` tick" }]);
});

test("fenced code blocks keep their content verbatim, including markdown and HTML", () => {
  const blocks = parseMarkdown("before\n```js\nconst a = `x`;\n- not a list\n<b>hi</b>\n```\nafter");
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[1], { type: "code", lang: "js", text: "const a = `x`;\n- not a list\n<b>hi</b>" });
});

test("an unclosed fence (still streaming) is a code block", () => {
  assert.deepEqual(parseMarkdown("```\nlet x"), [{ type: "code", lang: "", text: "let x" }]);
});

test("other markdown stays literal text", () => {
  const [block] = parseMarkdown("# Heading\n**bold** [link](http://x) <script>alert(1)</script>");
  assert.equal(block.type, "p");
  assert.equal(block.inline[0].text, "# Heading\n**bold** [link](http://x) <script>alert(1)</script>");
});

test("empty and non-string input give no blocks", () => {
  assert.deepEqual(parseMarkdown(""), []);
  assert.deepEqual(parseMarkdown(undefined), []);
});

import { parseDocument, parseRich } from "./markdown.js";

test("parseRich: text, `code` and **bold**; an unmatched marker stays literal", () => {
  assert.deepEqual(parseRich("**WL**: says `jwt.verify` at 10"), [
    { type: "bold", text: "WL" },
    { type: "text", text: ": says " },
    { type: "code", text: "jwt.verify" },
    { type: "text", text: " at 10" },
  ]);
  assert.deepEqual(parseRich("a ** b and `x"), [{ type: "text", text: "a ** b and `x" }]);
});

test("parseDocument: headings # to ###, deeper ones stay text", () => {
  assert.deepEqual(parseDocument("# One\n\n## Two\n\n### Three\n\n#### Four"), [
    { type: "h", level: 1, inline: [{ type: "text", text: "One" }] },
    { type: "h", level: 2, inline: [{ type: "text", text: "Two" }] },
    { type: "h", level: 3, inline: [{ type: "text", text: "Three" }] },
    { type: "p", inline: [{ type: "text", text: "#### Four" }] },
  ]);
});

test("parseDocument: a pipe table has a header, rows with inline bold and code, and ends at the first non-table line", () => {
  const blocks = parseDocument("| id | defects |\n|---|---|\n| s02 | **WL** `x` |\n| c01 | none |\nafter");
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0].header, [[{ type: "text", text: "id" }], [{ type: "text", text: "defects" }]]);
  assert.deepEqual(blocks[0].rows[0][1], [
    { type: "bold", text: "WL" },
    { type: "text", text: " " },
    { type: "code", text: "x" },
  ]);
  assert.equal(blocks[0].rows.length, 2);
  assert.deepEqual(blocks[1], { type: "p", inline: [{ type: "text", text: "after" }] });
});

test("parseDocument: an escaped pipe stays inside its cell; a row without a separator below is not a table", () => {
  const [table] = parseDocument("| a | b |\n|:--|--:|\n| x \\| y | z |");
  assert.deepEqual(table.rows[0][0], [{ type: "text", text: "x | y" }]);
  assert.equal(parseDocument("| just | a line |")[0].type, "p");
});

test("parseDocument keeps the Q16 blocks: bullets with bold, fenced code verbatim (even a table or heading inside)", () => {
  const blocks = parseDocument("- **a** b\n- c\n\n```\n# not a heading\n| x |\n|---|\n```");
  assert.equal(blocks[0].type, "ul");
  assert.deepEqual(blocks[0].items[0], [
    { type: "bold", text: "a" },
    { type: "text", text: " b" },
  ]);
  assert.deepEqual(blocks[1], { type: "code", text: "# not a heading\n| x |\n|---|", lang: "" });
});

test("parseDocument: HTML in the source stays a literal text run", () => {
  assert.deepEqual(parseDocument("<img src=x onerror=alert(1)>"), [
    { type: "p", inline: [{ type: "text", text: "<img src=x onerror=alert(1)>" }] },
  ]);
});

test("parseMarkdown is unchanged for model answers: headings, bold and tables stay literal text (Q16 guard)", () => {
  const source = "# Title\n\n**bold** text\n\n| a | b |\n|---|---|\n| 1 | 2 |";
  assert.deepEqual(parseMarkdown(source), [
    { type: "p", inline: [{ type: "text", text: "# Title" }] },
    { type: "p", inline: [{ type: "text", text: "**bold** text" }] },
    { type: "p", inline: [{ type: "text", text: "| a | b |\n|---|---|\n| 1 | 2 |" }] },
  ]);
});

test("parseDocument joins a hard-wrapped paragraph into one paragraph with single spaces; blank lines still split paragraphs", () => {
  assert.deepEqual(
    parseDocument("Manual review of the\n  generated answers, checked\nagainst the source.\n\nSecond paragraph."),
    [
      {
        type: "p",
        inline: [{ type: "text", text: "Manual review of the generated answers, checked against the source." }],
      },
      { type: "p", inline: [{ type: "text", text: "Second paragraph." }] },
    ],
  );
});

test("parseDocument: an indented line continues its bullet (joined with a space); a new bullet starts a new item", () => {
  const [list] = parseDocument(
    "- **cited** — each block is headed `File: path`,\n  with rules to copy\n  paths exactly.\n- second",
  );
  assert.equal(list.type, "ul");
  assert.equal(list.items.length, 2);
  assert.deepEqual(list.items[0], [
    { type: "bold", text: "cited" },
    { type: "text", text: " \u2014 each block is headed " },
    { type: "code", text: "File: path" },
    { type: "text", text: ", with rules to copy paths exactly." },
  ]);
});

test("parseDocument: fenced code keeps its line breaks verbatim", () => {
  const [code] = parseDocument("```\nline one\n  line two\n```");
  assert.deepEqual(code, { type: "code", text: "line one\n  line two", lang: "" });
});
