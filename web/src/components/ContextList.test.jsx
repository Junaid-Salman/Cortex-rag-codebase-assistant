import { test } from "vitest";
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import ContextList from "./ContextList.jsx";

const CONTEXT = [
  { source: "posts.js", startLine: 3, endLine: 18, files: null, text: "const createPost = () => {};" },
  {
    source: "routes/a.js",
    startLine: null,
    endLine: null,
    files: ["routes/a.js", "routes/b.js"],
    text: "<script>alert(1)</script>",
  },
];

test("collapsed by default, with the document count in the toggle", () => {
  render(<ContextList context={CONTEXT} />);
  const toggle = screen.getByRole("button", { name: /Context the model saw · 2 documents/ });
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(screen.queryByText("posts.js"), null);
});

test("opened: each document shows its source, 'lines a-b' or 'whole file', and the files a graph document surfaces", () => {
  render(<ContextList context={CONTEXT} />);
  fireEvent.click(screen.getByRole("button", { name: /Context the model saw/ }));
  assert.ok(screen.getByText("posts.js"));
  assert.ok(screen.getByText("lines 3-18"));
  assert.ok(screen.getByText("whole file"));
  assert.ok(screen.getByText("Files: routes/a.js, routes/b.js"));
  assert.equal(
    screen.queryByText("const createPost = () => {};"),
    null,
    "text stays closed until the document is opened",
  );
});

test("a document opens to its text as plain text (never markup)", () => {
  render(<ContextList context={CONTEXT} />);
  fireEvent.click(screen.getByRole("button", { name: /Context the model saw/ }));
  fireEvent.click(screen.getByRole("button", { name: /routes\/a\.js/ }));
  assert.equal(screen.getByText("<script>alert(1)</script>").tagName, "PRE");
  assert.equal(document.querySelector("script"), null);
  fireEvent.click(screen.getByRole("button", { name: /routes\/a\.js/ }));
  assert.equal(screen.queryByText("<script>alert(1)</script>"), null);
});

test("one document uses the singular; no context renders a zero count without crashing", () => {
  const { unmount } = render(<ContextList context={[CONTEXT[0]]} />);
  assert.ok(screen.getByText(/· 1 document$/));
  unmount();
  render(<ContextList context={undefined} />);
  assert.ok(screen.getByText(/· 0 documents/));
});
