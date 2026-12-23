import { test } from "node:test";
import assert from "node:assert/strict";
import { Document } from "@langchain/core/documents";
import { attributeSources, docKey, serializeContext } from "./sources.js";
import { withLocation } from "./citations.js";

const chunk = (source, startLine, endLine, text = "code") =>
  new Document({ pageContent: text, metadata: { source, startLine, endLine } });
const graphDoc = (source, files, text = "graph") =>
  new Document({ pageContent: text, metadata: { source, files, startLine: null, endLine: null } });

test("serializeContext matches the saved-answer shape and keeps files", () => {
  const out = serializeContext([chunk("a.js", 3, 18, "body"), graphDoc("b.js", ["b.js", "c.js"])]);
  assert.deepEqual(out[0], { source: "a.js", startLine: 3, endLine: 18, files: null, text: "body" });
  assert.deepEqual(out[1], { source: "b.js", startLine: null, endLine: null, files: ["b.js", "c.js"], text: "graph" });
});

test("docKey is equal for equal docs and differs by range", () => {
  assert.equal(docKey(chunk("a.js", 1, 2)), docKey(chunk("a.js", 1, 2)));
  assert.notEqual(docKey(chunk("a.js", 1, 2)), docKey(chunk("a.js", 3, 4)));
});

test("attributeSources marks vector-only, graph-only and both", () => {
  const v1 = chunk("a.js", 1, 5, "va");
  const v2 = chunk("b.js", 1, 5, "vb");
  const g1 = graphDoc("c.js", ["c.js", "d.js"], "gc");
  const g2 = graphDoc("b.js", ["b.js"], "gb");
  const both = chunk("e.js", 1, 2, "both");
  const hybrid = [v1, g1, both, v2].map(withLocation);
  const out = attributeSources({ hybrid, vector: [v1, both, v2], graph: [g2, g1, both] });
  assert.deepEqual(
    out.map((s) => s.retrievers),
    [["vector"], ["graph"], ["vector", "graph"], ["vector"]],
  );
  assert.equal(out[0].vectorRank, 1);
  assert.equal(out[0].graphRank, null);
  assert.equal(out[1].graphRank, 2);
  assert.equal(out[1].kind, "graph");
  assert.equal(out[2].vectorRank, 2);
  assert.equal(out[2].graphRank, 3);
  assert.equal(out[2].kind, "chunk");
  assert.deepEqual(
    out.map((s) => s.rank),
    [1, 2, 3, 4],
  );
});

test("graph docs surface every file in metadata.files", () => {
  const g = graphDoc("c.js", ["c.js", "d.js"]);
  const [s] = attributeSources({ hybrid: [withLocation(g)], vector: [], graph: [g] });
  assert.deepEqual(s.surfacedFiles, ["c.js", "d.js"]);
});

test("purely semantic question: empty graph run -> graphRank null, vector only", () => {
  const v = chunk("a.js", 1, 5);
  const [s] = attributeSources({ hybrid: [withLocation(v)], vector: [v], graph: [] });
  assert.deepEqual(s.retrievers, ["vector"]);
  assert.equal(s.graphRank, null);
  assert.deepEqual(s.surfacedFiles, ["a.js"]);
});

test("graph file doc without a range -> location is empty and lines null", () => {
  const g = graphDoc("b.js", ["b.js"]);
  const [s] = attributeSources({ hybrid: [withLocation(g)], vector: [], graph: [g] });
  assert.equal(s.location, "");
  assert.equal(s.startLine, null);
  assert.equal(s.endLine, null);
});

test("chunk with a range gets a location label", () => {
  const v = chunk("a.js", 3, 18);
  const [s] = attributeSources({ hybrid: [withLocation(v)], vector: [v], graph: [] });
  assert.equal(s.location, " (lines 3-18)");
});
