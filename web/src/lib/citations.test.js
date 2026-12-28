// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { buildChips, summarizeCheck } from "./citations.js";

const check = (over = {}) => ({
  files: [],
  nonexistentFiles: [],
  ungroundedFiles: [],
  lineCites: [],
  invalidLineCites: [],
  unattributedLineCites: 0,
  ...over,
});

const GOOD = check({
  files: [
    { token: "authMiddleware.js", resolved: "middleware/authMiddleware.js", grounded: true },
    { token: "routes/postRoutes.js", resolved: "routes/postRoutes.js", grounded: true },
  ],
  lineCites: [
    { file: "middleware/authMiddleware.js", a: 3, b: 18, valid: true },
    { file: "middleware/authMiddleware.js", a: 8, b: 8, valid: true },
    { file: "routes/postRoutes.js", a: 9, b: 9, valid: true },
  ],
});

test("one chip per cited range, labelled basename:a-b with the full path as title", () => {
  const chips = buildChips({ citationCheck: GOOD });
  assert.deepEqual(
    chips.map((c) => [c.label, c.title, c.start, c.end, c.warning]),
    [
      ["authMiddleware.js:3-18", "middleware/authMiddleware.js", 3, 18, false],
      ["authMiddleware.js:8", "middleware/authMiddleware.js", 8, 8, false],
      ["postRoutes.js:9", "routes/postRoutes.js", 9, 9, false],
    ],
  );
});

test("a cited file with no line numbers is one whole-file chip", () => {
  const chips = buildChips({
    citationCheck: check({ files: [{ token: "a.js", resolved: "src/a.js", grounded: true }] }),
  });
  assert.deepEqual(
    chips.map((c) => [c.label, c.start, c.end]),
    [["a.js", null, null]],
  );
});

test("failing citations are flagged: nonexistent, ungrounded, line range outside the context", () => {
  const chips = buildChips({
    citationCheck: check({
      files: [
        { token: "ghost.js", resolved: null, grounded: false },
        { token: "other.js", resolved: "src/other.js", grounded: false },
        { token: "ok.js", resolved: "src/ok.js", grounded: true },
      ],
      lineCites: [{ file: "src/ok.js", a: 900, b: 950, valid: false }],
    }),
  });
  const by = Object.fromEntries(chips.map((c) => [c.file, c]));
  assert.equal(by["ghost.js"].problem, "nonexistent");
  assert.equal(by["ghost.js"].openable, false);
  assert.equal(by["src/other.js"].problem, "ungrounded");
  assert.equal(by["src/ok.js"].problem, "invalid-lines");
  assert.ok(chips.every((c) => c.warning));
});

test("duplicate citations collapse to one chip", () => {
  const chips = buildChips({
    citationCheck: check({
      files: [{ token: "a.js", resolved: "a.js", grounded: true }],
      lineCites: [
        { file: "a.js", a: 1, b: 2, valid: true },
        { file: "a.js", a: 1, b: 2, valid: true },
      ],
    }),
  });
  assert.equal(chips.length, 1);
});

test("with no citation check, chips come from the retrieval sources (ranges only when known)", () => {
  const chips = buildChips({
    citationCheck: null,
    sources: [
      { source: "src/a.js", startLine: 3, endLine: 9 },
      { source: "src/a.js", startLine: 3, endLine: 9 },
      { source: "src/graph.js", startLine: null, endLine: null, kind: "graph" },
    ],
  });
  assert.deepEqual(
    chips.map((c) => [c.label, c.warning, c.openable]),
    [
      ["a.js:3-9", false, true],
      ["graph.js", false, true],
    ],
  );
});

test("summary: all good", () => {
  assert.deepEqual(summarizeCheck(GOOD), {
    variant: "success",
    text: "All 3 citations point to code the answer was based on",
  });
});

test("summary: ungrounded file is a warning", () => {
  const s = summarizeCheck(
    check({ files: [{ token: "x.js", resolved: "x.js", grounded: false }], ungroundedFiles: ["x.js"] }),
  );
  assert.equal(s.variant, "warning");
  assert.match(s.text, /outside the code the answer was based on: x\.js/);
});

test("summary: nonexistent file is danger and wins over the other problems", () => {
  const s = summarizeCheck(
    check({
      files: [
        { token: "ghost.js", resolved: null, grounded: false },
        { token: "x.js", resolved: "x.js", grounded: false },
      ],
      nonexistentFiles: ["ghost.js"],
      ungroundedFiles: ["x.js"],
      invalidLineCites: [{ file: "x.js", a: 1, b: 2, valid: false }],
    }),
  );
  assert.equal(s.variant, "danger");
  assert.match(s.text, /1 cited file doesn't exist in this repo: ghost\.js/);
});

test("summary: invalid line ranges are a warning", () => {
  const s = summarizeCheck(
    check({
      files: [{ token: "x.js", resolved: "x.js", grounded: true }],
      lineCites: [{ file: "x.js", a: 90, b: 99, valid: false }],
      invalidLineCites: [{ file: "x.js", a: 90, b: 99, valid: false }],
    }),
  );
  assert.equal(s.variant, "warning");
  assert.match(s.text, /1 cited line range falls outside/);
});

test("summary: no check, and nothing cited", () => {
  assert.equal(summarizeCheck(null).variant, "none");
  assert.equal(summarizeCheck(check()).variant, "neutral");
});
