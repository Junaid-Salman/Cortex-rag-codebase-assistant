import { test } from "vitest";
import assert from "node:assert/strict";
import { render, screen, within } from "@testing-library/react";
import AnswerColumn from "./AnswerColumn.jsx";

const CHECK = (over = {}) => ({
  files: [
    { token: "posts.js", resolved: "posts.js", grounded: true },
    { token: "auth.js", resolved: "auth.js", grounded: true },
  ],
  nonexistentFiles: [],
  ungroundedFiles: [],
  lineCites: [{ file: "posts.js", a: 3, b: 18, valid: true }],
  invalidLineCites: [],
  unattributedLineCites: 0,
  expectedFilesCited: 1,
  expectedFilesTotal: 2,
  ...over,
});
const ANSWER = (over = {}) => ({
  seconds: 219.4,
  answer: "The flow starts in the router.",
  context: [],
  citationCheck: CHECK(),
  ...over,
});
const META = (over = {}) => ({ id: "answers-cited", promptVersion: "cited", ...over });
const ASK = { status: "ready", tag: "social-network", open: () => {} };
const bar = () => document.querySelector("[data-tone]");

test("title and subtitle come from the label map; an unknown set falls back to its prompt version and id", () => {
  const { unmount } = render(
    <AnswerColumn meta={META({ id: "answers-legacy", promptVersion: "legacy" })} answer={ANSWER()} />,
  );
  assert.ok(screen.getByRole("heading", { name: "Legacy prompt" }));
  assert.ok(screen.getByText("answers-legacy · no citations asked"));
  unmount();
  render(<AnswerColumn meta={META({ id: "answers-future" })} answer={ANSWER()} />);
  assert.ok(screen.getByRole("heading", { name: "cited prompt" }));
  assert.ok(screen.getByText("answers-future"));
});

test("shows the time in seconds and the full answer, last paragraph included, with no quotes or truncation", () => {
  const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1} of the answer.`).join("\n\n");
  render(<AnswerColumn meta={META()} answer={ANSWER({ answer: long })} />);
  assert.ok(screen.getByText("219 s"));
  assert.ok(screen.getByText("Paragraph 1 of the answer."));
  assert.ok(screen.getByText("Paragraph 60 of the answer."));
});

test("a <script> or <img onerror> in the answer renders as text", () => {
  render(
    <AnswerColumn
      meta={META()}
      answer={ANSWER({ answer: "<script>window.hacked=1</script>\n\n<img src=x onerror=alert(1)>" })}
    />,
  );
  assert.ok(screen.getByText("<script>window.hacked=1</script>"));
  assert.equal(document.querySelector("script"), null);
  assert.equal(document.querySelector("img[onerror]"), null);
});

test("cited chips come from the check, one per cited file range, each with Open in Ask", () => {
  render(<AnswerColumn meta={META()} answer={ANSWER()} ask={ASK} />);
  assert.ok(screen.getByText("posts.js:3-18"));
  assert.ok(screen.getByText("auth.js"));
  assert.ok(screen.getByRole("link", { name: "Open posts.js in Ask" }));
});

test("the cited prompt with everything grounded: success bar with the Lab copy and a check icon", () => {
  render(<AnswerColumn meta={META()} answer={ANSWER()} />);
  assert.equal(bar().dataset.tone, "success");
  assert.equal(bar().textContent, "2 files cited, all grounded · 1 line range, valid · 1 of 2 expected");
});

test("check variants: nonexistent file is danger, ungrounded or invalid lines are warning", () => {
  const { unmount } = render(
    <AnswerColumn meta={META()} answer={ANSWER({ citationCheck: CHECK({ nonexistentFiles: ["ghost.js"] }) })} />,
  );
  assert.equal(bar().dataset.tone, "danger");
  unmount();
  const second = render(
    <AnswerColumn meta={META()} answer={ANSWER({ citationCheck: CHECK({ ungroundedFiles: ["auth.js"] }) })} />,
  );
  assert.equal(bar().dataset.tone, "warning");
  second.unmount();
  render(<AnswerColumn meta={META()} answer={ANSWER({ citationCheck: CHECK({ invalidLineCites: [{}] }) })} />);
  assert.equal(bar().dataset.tone, "warning");
  assert.match(bar().textContent, /1 invalid/);
});

test("the legacy prompt gets a neutral bar that says 'named' and no line ranges", () => {
  render(
    <AnswerColumn
      meta={META({ id: "answers-legacy", promptVersion: "legacy" })}
      answer={ANSWER({ citationCheck: CHECK({ lineCites: [] }) })}
    />,
  );
  assert.equal(bar().dataset.tone, "muted");
  assert.equal(bar().textContent, "2 files named, no line ranges · 1 of 2 expected files");
});

test("REPO_NOT_FOUND (citationCheck null): neutral 'unavailable' bar, the answer still shown, no chips", () => {
  render(<AnswerColumn meta={META()} answer={ANSWER({ citationCheck: null })} ask={ASK} />);
  assert.equal(bar().dataset.tone, "muted");
  assert.equal(bar().textContent, "Citation check unavailable: the dataset's repo folder isn't on this computer");
  assert.ok(screen.getByText("The flow starts in the router."));
  assert.equal(screen.queryByRole("link", { name: /in Ask/ }), null);
});

test("the context list sits in the card, collapsed, with its count", () => {
  const context = [{ source: "posts.js", startLine: 1, endLine: 2, files: null, text: "x" }];
  render(<AnswerColumn meta={META()} answer={ANSWER({ context })} />);
  const card = screen.getByRole("article", { name: "Cited prompt" });
  assert.ok(within(card).getByRole("button", { name: /Context the model saw · 1 document/ }));
});

test("cited chips show the full repo path (with the line range), never just the file name", () => {
  const check = CHECK({
    files: [{ token: "postController.js", resolved: "controller/postController.js", grounded: true }],
    lineCites: [{ file: "controller/postController.js", a: 21, b: 41, valid: true }],
  });
  render(<AnswerColumn meta={META()} answer={ANSWER({ citationCheck: check })} ask={ASK} />);
  assert.ok(screen.getByText("controller/postController.js:21-41"));
  assert.equal(screen.queryByText("postController.js:21-41"), null);
  assert.ok(screen.getByRole("link", { name: "Open controller/postController.js in Ask" }));
});

test("each Open in Ask link carries the tag and the encoded path, so it works without a click", () => {
  render(<AnswerColumn meta={META()} answer={ANSWER()} ask={ASK} />);
  const hrefs = screen.getAllByRole("link", { name: /in Ask$/ }).map((a) => a.getAttribute("href"));
  assert.ok(hrefs.length > 0);
  for (const href of hrefs) assert.match(href, /^#\/ask\?tag=social-network&file=[^&]+$/);
});
