// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { groupedBars, minPlotWidth, typeBars } from "./chartLayout.js";

const configs = ["naive", "ast", "graph", "hybrid"];
const metrics = ["hit", "recall"];
const values = {
  hit: { naive: 1, ast: 0.8, graph: 0.4, hybrid: 1 },
  recall: { naive: 0.825, ast: 0, graph: 1.4, hybrid: -0.2 },
};

test("groupedBars: bars stay inside the plot, in input order, bottom-aligned, values clamped to 0-1", () => {
  const { groups } = groupedBars({ metrics, configs, values, width: 892, height: 150 });
  assert.deepEqual(
    groups.map((g) => g.metric),
    metrics,
  );
  for (const g of groups) {
    assert.deepEqual(
      g.bars.map((b) => b.config),
      configs,
    );
    for (const b of g.bars) {
      assert.ok(b.height >= 0 && b.height <= 150);
      assert.ok(b.x >= 0 && b.x + b.width <= 892 + 1e-9);
      assert.equal(b.y + b.height, 150, "bars sit on the baseline");
      assert.ok(b.value >= 0 && b.value <= 1);
    }
  }
  const hit = groups[0].bars;
  assert.equal(hit[2].height, 60, "0.40 of 150");
  assert.equal(groups[1].bars[1].height, 0, "zero is zero-height");
  assert.equal(groups[1].bars[2].value, 1, "1.4 is clamped");
  assert.equal(groups[1].bars[3].value, 0, "-0.2 is clamped");
  assert.ok(hit[0].labelY < hit[0].y, "the label sits above its bar");
});

test("groupedBars skips missing values but keeps the other bars where they were", () => {
  const full = groupedBars({
    metrics: ["m"],
    configs,
    values: { m: { naive: 1, ast: 1, graph: 1, hybrid: 1 } },
    width: 400,
    height: 100,
  });
  const gap = groupedBars({
    metrics: ["m"],
    configs,
    values: { m: { naive: 1, ast: null, graph: undefined, hybrid: 1 } },
    width: 400,
    height: 100,
  });
  assert.deepEqual(
    gap.groups[0].bars.map((b) => b.config),
    ["naive", "hybrid"],
  );
  assert.equal(gap.groups[0].bars[1].x, full.groups[0].bars[3].x);
});

test("groupedBars copes with no metrics or configs", () => {
  assert.deepEqual(groupedBars({ metrics: [], configs, values: {}, width: 100, height: 50 }), { groups: [] });
  assert.deepEqual(groupedBars({ metrics: ["a"], configs: [], values: {}, width: 100, height: 50 }).groups[0].bars, []);
});

test("typeBars: width is value * track, clamped, missing skipped, order stable", () => {
  const out = typeBars({
    types: ["semantic", "structural"],
    configs: ["naive", "hybrid"],
    values: { semantic: { naive: 0.5, hybrid: 2 }, structural: { naive: null, hybrid: 0 } },
    trackWidth: 220,
  });
  assert.deepEqual(out[0].rows, [
    { config: "naive", value: 0.5, width: 110 },
    { config: "hybrid", value: 1, width: 220 },
  ]);
  assert.deepEqual(out[1].rows, [{ config: "hybrid", value: 0, width: 0 }]);
});

const four = ["a", "b", "c", "d"];
const full = Object.fromEntries(four.map((m) => [m, { naive: 1, ast: 1, graph: 1, hybrid: 1 }]));
const edges = (width) => {
  const { groups } = groupedBars({ metrics: four, configs, values: full, width, height: 100 });
  return groups.map((g) => [g.bars[0].x, g.bars.at(-1).x + g.bars.at(-1).width]);
};

test("groupedBars spreads the groups evenly: first at 0, last ending at the width, bars keep their 26 px", () => {
  const e = edges(850);
  assert.equal(e[0][0], 0);
  assert.equal(e[3][1], 850);
  const gaps = e.slice(1).map(([start], i) => start - e[i][1]);
  for (const g of gaps) assert.ok(Math.abs(g - gaps[0]) < 1e-9 && g >= 40);
  const { groups } = groupedBars({ metrics: four, configs, values: full, width: 850, height: 100 });
  assert.ok(groups.every((g) => g.bars.every((b) => b.width === 26)));
});

test("groupedBars never packs groups closer than 40: at the minimum width the gaps are exactly 40, narrower shrinks the bars", () => {
  const min = minPlotWidth(4, 4);
  assert.equal(min, 4 * 122 + 3 * 40);
  const atMin = edges(min);
  assert.equal(atMin[1][0] - atMin[0][1], 40);
  const narrow = edges(min - 80);
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(narrow[i][0] - narrow[i - 1][1] - 40) < 1e-9);
  assert.equal(narrow[3][1], min - 80);
});

test("groupedBars with one group puts it at 0", () => {
  const { groups } = groupedBars({ metrics: ["a"], configs, values: full, width: 700, height: 100 });
  assert.equal(groups[0].x, 0);
});
