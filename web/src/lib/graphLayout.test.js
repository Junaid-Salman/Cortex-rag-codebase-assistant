// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { layoutGraph, MAX_NEIGHBOURS } from "./graphLayout.js";
import { focusKey, symbolContaining } from "./graphFocus.js";

const callers = (n) => Array.from({ length: n }, (_, i) => ({ file: `routes/r${i}.js`, line: i + 1, scope: "x" }));

test("centre node is in the middle and there are no edges with no neighbours", () => {
  const g = layoutGraph({ symbol: "protect" });
  assert.equal(g.nodes.length, 1);
  assert.deepEqual([g.nodes[0].x, g.nodes[0].y], [139.5, 75]);
  assert.deepEqual(g.edges, []);
  assert.equal(g.more, 0);
});

test("one neighbour gets one node and one edge", () => {
  const g = layoutGraph({ symbol: "f", callers: callers(1) });
  assert.equal(g.nodes.length, 2);
  assert.deepEqual(g.edges, [{ from: "center", to: "caller:routes/r0.js" }]);
});

test("four callers sit in the four corners around the centre", () => {
  const g = layoutGraph({ symbol: "f", callers: callers(4) });
  const [center, ...rest] = g.nodes;
  const quadrants = rest.map((n) => `${n.x < center.x ? "L" : "R"}${n.y < center.y ? "T" : "B"}`).sort();
  assert.deepEqual(quadrants, ["LB", "LT", "RB", "RT"]);
});

test("the layout is deterministic and stays inside the card for 0, 1, 4, 8 and 20 neighbours", () => {
  for (const n of [0, 1, 4, 8, 20]) {
    const input = { symbol: "f", callers: callers(n) };
    const a = layoutGraph(input);
    assert.deepEqual(layoutGraph(input), a, `n=${n}`);
    assert.equal(a.nodes.length - 1, Math.min(n, MAX_NEIGHBOURS));
    assert.equal(a.more, Math.max(0, n - MAX_NEIGHBOURS));
    for (const node of a.nodes) {
      assert.ok(node.x - node.r >= 0 && node.x + node.r <= a.width, `x in range, n=${n}`);
      assert.ok(node.y - node.r >= 0 && node.y + node.r <= a.height, `y in range, n=${n}`);
    }
  }
});

test("several call sites in one file are one node; callers come before callees; duplicates collapse", () => {
  const g = layoutGraph({
    symbol: "f",
    callers: [
      { file: "a.js", line: 1 },
      { file: "a.js", line: 9 },
    ],
    callees: [{ name: "verify" }, { name: "verify" }, { name: "find" }],
  });
  assert.deepEqual(
    g.nodes.map((n) => [n.kind, n.label]),
    [
      ["center", "f"],
      ["caller", "a"],
      ["callee", "verify"],
      ["callee", "find"],
    ],
  );
});

test("long labels are shortened but keep the full text as the title", () => {
  const g = layoutGraph({ symbol: "aVeryLongFunctionNameIndeed", callees: [{ name: "anotherExtremelyLongName" }] });
  assert.ok(g.nodes[0].label.length <= 14 && g.nodes[0].label.endsWith("…"));
  assert.equal(g.nodes[0].title, "aVeryLongFunctionNameIndeed");
  assert.equal(g.nodes[1].title, "anotherExtremelyLongName");
});

test("symbolContaining picks the narrowest symbol containing the line, and null otherwise", () => {
  const symbols = [
    { name: "outer", startLine: 1, endLine: 50 },
    { name: "inner", startLine: 10, endLine: 20 },
    { name: "norange", startLine: null, endLine: null },
  ];
  assert.equal(symbolContaining(symbols, 12), "inner");
  assert.equal(symbolContaining(symbols, 30), "outer");
  assert.equal(symbolContaining(symbols, 99), null);
  assert.equal(symbolContaining(symbols, null), null);
  assert.equal(symbolContaining(undefined, 3), null);
});

test("focusKey is stable and distinguishes focuses", () => {
  assert.equal(focusKey("t", null), null);
  assert.equal(focusKey("t", { file: "a", line: 1 }), focusKey("t", { file: "a", line: 1 }));
  assert.notEqual(focusKey("t", { file: "a", line: 1 }), focusKey("t", { file: "a", line: 2 }));
  assert.notEqual(focusKey("t", { symbol: "a" }), focusKey("u", { symbol: "a" }));
});
