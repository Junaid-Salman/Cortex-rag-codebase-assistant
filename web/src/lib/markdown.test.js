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
