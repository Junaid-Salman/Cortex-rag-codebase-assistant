import { test } from "vitest";
import assert from "node:assert/strict";
import { render, screen, within } from "@testing-library/react";
import ReviewText from "./ReviewText.jsx";

test("headings render one level below the page's own h1", () => {
  render(<ReviewText text={"# One\n\n## Two\n\n### Three"} />);
  assert.ok(screen.getByRole("heading", { level: 2, name: "One" }));
  assert.ok(screen.getByRole("heading", { level: 3, name: "Two" }));
  assert.ok(screen.getByRole("heading", { level: 4, name: "Three" }));
});

test("paragraphs, bullets, bold as <strong> and inline code as <code>", () => {
  const { container } = render(<ReviewText text={"A **WL** and `x.js`.\n\n- one **b**\n- two"} />);
  assert.equal(container.querySelector("p strong").textContent, "WL");
  assert.equal(container.querySelector("p code").textContent, "x.js");
  assert.equal(screen.getAllByRole("listitem").length, 2);
  assert.equal(container.querySelector("li strong").textContent, "b");
});

test("a table renders with a header row and body rows, bold and code inside cells", () => {
  render(<ReviewText text={"| id | defects |\n|---|---|\n| s02 | **WL** `x` |\n| c01 | none |"} />);
  const table = screen.getByRole("table");
  assert.deepEqual(
    within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent),
    ["id", "defects"],
  );
  assert.equal(within(table).getAllByRole("row").length, 3);
  const row = within(table).getAllByRole("row")[1];
  assert.equal(row.querySelector("strong").textContent, "WL");
  assert.equal(row.querySelector("code").textContent, "x");
});

test("a fenced block is a <pre><code> with its text verbatim", () => {
  const { container } = render(<ReviewText text={"```\n# not a heading\n```"} />);
  assert.equal(container.querySelector("pre code").textContent, "# not a heading");
  assert.equal(screen.queryByRole("heading"), null);
});

test("HTML and script in the source stay text, never elements", () => {
  const { container } = render(<ReviewText text={"<img src=x onerror=alert(1)> <script>window.hacked=1</script>"} />);
  assert.equal(container.querySelector("img"), null);
  assert.equal(container.querySelector("script"), null);
  assert.ok(screen.getByText(/<img src=x onerror=alert\(1\)> <script>window\.hacked=1<\/script>/));
});

test("a hard-wrapped paragraph renders as one paragraph and an indented line joins its bullet", () => {
  const { container } = render(<ReviewText text={"first line\nsecond line\n\n- item one\n  continues here"} />);
  assert.equal(container.querySelectorAll("p").length, 1);
  assert.equal(container.querySelector("p").textContent, "first line second line");
  assert.equal(screen.getAllByRole("listitem").length, 1);
  assert.equal(screen.getByRole("listitem").textContent, "item one continues here");
});
