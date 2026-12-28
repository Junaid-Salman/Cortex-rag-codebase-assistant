import { test } from "vitest";
import assert from "node:assert/strict";
import { render } from "@testing-library/react";
import AnswerText from "./AnswerText.jsx";

test("renders paragraphs, bullets, inline code and fenced blocks", () => {
  const { container } = render(<AnswerText text={"Intro `fn()`\n\n- one\n- two\n\n```\nconst x = 1;\n```"} />);
  assert.equal(container.querySelectorAll("p").length, 1);
  assert.equal(container.querySelectorAll("li").length, 2);
  assert.equal(container.querySelector("p code").textContent, "fn()");
  assert.equal(container.querySelector("pre code").textContent, "const x = 1;");
});

test("a <script> or other HTML in model output renders as text, not as elements", () => {
  const evil = '<script>window.__pwned = true</script><img src=x onerror="window.__pwned = true"><b>bold</b>';
  const { container } = render(<AnswerText text={evil} />);
  assert.equal(container.querySelector("script"), null);
  assert.equal(container.querySelector("img"), null);
  assert.equal(container.querySelector("b"), null);
  assert.equal(container.textContent, evil);
  assert.equal(window.__pwned, undefined);
});

test("HTML inside a code fence and inline code stays text", () => {
  const { container } = render(<AnswerText text={"`<i>x</i>`\n\n```\n<script>1</script>\n```"} />);
  assert.equal(container.querySelector("i"), null);
  assert.equal(container.querySelector("script"), null);
  assert.equal(container.querySelector("pre code").textContent, "<script>1</script>");
});

test("the caret is decorative and only shown while streaming", () => {
  const { container, rerender } = render(<AnswerText text="hi" caret />);
  assert.equal(container.querySelector('[aria-hidden="true"]').textContent, "▍");
  rerender(<AnswerText text="hi" />);
  assert.equal(container.querySelector('[aria-hidden="true"]'), null);
});
