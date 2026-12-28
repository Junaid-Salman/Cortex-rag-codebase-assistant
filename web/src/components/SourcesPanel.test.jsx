import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SourcesPanel from "./SourcesPanel.jsx";

const chunk = (rank, source, extra = {}) => ({
  rank,
  source,
  startLine: 3,
  endLine: 18,
  location: " (lines 3-18)",
  files: null,
  surfacedFiles: [source],
  retrievers: ["vector"],
  vectorRank: rank,
  graphRank: null,
  kind: "chunk",
  preview: `preview of ${source}`,
  ...extra,
});

const SOURCES = [
  chunk(1, "middleware/authMiddleware.js", { retrievers: ["vector", "graph"], graphRank: 1 }),
  chunk(2, "routes/postRoutes.js", { retrievers: ["graph"], vectorRank: null, graphRank: 2 }),
  chunk(3, "controller/authController.js", { startLine: 12, endLine: 40 }),
  chunk(4, "a.js"),
  chunk(5, "b.js"),
];

test("shows the first three rows, the summary and badges, then 'Show N more'", async () => {
  render(<SourcesPanel sources={SOURCES} />);
  assert.ok(screen.getByText("5 found · vector + graph"));
  assert.equal(screen.getAllByRole("listitem").length, 3);
  assert.ok(screen.getByText("vector #1"));
  assert.ok(screen.getByText("graph #1"));
  assert.ok(screen.getByText("graph #2"));
  assert.ok(screen.getByText("middleware/authMiddleware.js:3-18"));
  await userEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
  assert.equal(screen.getAllByRole("listitem").length, 5);
  await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
  assert.equal(screen.getAllByRole("listitem").length, 3);
});

test("a row reports the selection with its line range", async () => {
  const onSelect = vi.fn();
  render(<SourcesPanel sources={SOURCES} onSelect={onSelect} />);
  await userEvent.click(screen.getByRole("button", { name: /controller\/authController\.js/ }));
  assert.deepEqual(onSelect.mock.calls[0][0], { file: "controller/authController.js", start: 12, end: 40 });
});

test("expanding a row shows the preview; a graph entry lists every surfaced file (metadata.files rule)", async () => {
  const onSelect = vi.fn();
  const graph = chunk(1, "src/fn.js", {
    kind: "graph",
    startLine: null,
    endLine: null,
    files: ["src/fn.js", "routes/a.js", "routes/b.js"],
    surfacedFiles: ["src/fn.js", "routes/a.js", "routes/b.js"],
    retrievers: ["graph"],
    vectorRank: null,
    graphRank: 1,
    preview: "protect is defined in src/fn.js",
  });
  render(<SourcesPanel sources={[graph]} onSelect={onSelect} />);
  await userEvent.click(screen.getByRole("button", { name: "Show details for source 1" }));
  assert.ok(screen.getByText("protect is defined in src/fn.js"));
  const files = within(screen.getByText("Files this graph entry surfaces").nextSibling).getAllByRole("button");
  assert.deepEqual(
    files.map((b) => b.textContent),
    ["src/fn.js", "routes/a.js", "routes/b.js"],
  );
  await userEvent.click(files[1]);
  assert.deepEqual(onSelect.mock.calls[0][0], { file: "routes/a.js", start: null, end: null });
  // No range: the row path has no :line suffix and opens the whole file.
  await userEvent.click(screen.getAllByRole("button", { name: "src/fn.js" })[0]);
  assert.deepEqual(onSelect.mock.calls[1][0], { file: "src/fn.js", start: null, end: null });
});

test("NO_GRAPH_ROWS adds the vector-only note; empty sources render nothing", () => {
  const { container, rerender } = render(<SourcesPanel sources={[chunk(1, "a.js")]} warnings={["NO_GRAPH_ROWS"]} />);
  assert.ok(screen.getByText("This index has no graph, so only vector search ran."));
  rerender(<SourcesPanel sources={[]} />);
  assert.equal(container.firstChild, null);
});
