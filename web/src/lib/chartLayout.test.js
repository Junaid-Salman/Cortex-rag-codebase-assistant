// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { groupedBars, typeBars } from "./chartLayout.js";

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
