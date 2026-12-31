import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import MetricChart from "./MetricChart.jsx";

const OVERALL = {
  naive: { hit: 1, recall: 0.825, precision: 0.398, mrr: 0.95 },
  ast: { hit: 1, recall: 0.8, precision: 0.38, mrr: 0.9375 },
  graph: { hit: 0.8, recall: 0.76, precision: 0.5, mrr: 0.8 },
  hybrid: { hit: 1, recall: 0.9875, precision: 0.434, mrr: 0.9 },
};
const CONFIGS = ["naive", "ast", "graph", "hybrid"];
const bars = () => [...document.querySelectorAll("rect[data-config]")];

test("a bar per config in each of the four groups, in the fixed order, with a value label on every bar", () => {
  render(<MetricChart k={5} configs={CONFIGS} overall={OVERALL} />);
  assert.equal(bars().length, 16);
  assert.deepEqual(
    bars()
      .slice(0, 4)
      .map((b) => b.dataset.config),
    CONFIGS,
  );
  const img = screen.getByRole("img");
  for (const label of ["Hit rate", "Recall", "Precision", "MRR"]) assert.ok(within(img).getByText(label));
  const texts = [...img.querySelectorAll("text")].map((t) => t.textContent);
  for (const v of ["100%", "80%", "0.83", "0.99", "0.43", "0.90"]) assert.ok(texts.includes(v), v);
});

test("bars keep the Figma size (26 wide, 150 x value tall, 6 apart); the groups spread across the whole plot", () => {
  render(<MetricChart k={5} configs={CONFIGS} overall={OVERALL} />);
  const all = bars();
  const [naiveHit, astHit] = all;
  assert.equal(Number(naiveHit.getAttribute("width")), 26);
  assert.equal(Number(naiveHit.getAttribute("height")), 150);
  assert.equal(Number(astHit.getAttribute("x")) - Number(naiveHit.getAttribute("x")), 32);
  assert.equal(Number(all[2].getAttribute("height")), 120, "graph hit rate 0.80");
  const starts = [0, 4, 8, 12].map((i) => Number(all[i].getAttribute("x")));
  assert.equal(starts[0], 0, "first group at the left edge");
  const last = all[15];
  assert.equal(
    Number(last.getAttribute("x")) + Number(last.getAttribute("width")),
    850,
    "last group ends at the right edge",
  );
  const gaps = starts.slice(1).map((x, i) => x - starts[i] - 122);
  assert.ok(
    gaps.every((g) => Math.abs(g - gaps[0]) < 1e-6 && g >= 40),
    `even gaps >= 40: ${gaps}`,
  );
});

test("the accessible summary names every value; a missing config is left out, never NaN", () => {
  const { naive, ast, hybrid } = OVERALL;
  render(<MetricChart k={5} configs={CONFIGS} overall={{ naive, ast, hybrid }} />);
  const label = screen.getByRole("img").getAttribute("aria-label");
  assert.match(label, /Recall at k=5: naive 0\.83, ast 0\.80, hybrid 0\.99/);
  assert.match(label, /Hit rate at k=5: naive 100%, ast 100%, hybrid 100%/);
  assert.doesNotMatch(label, /graph|NaN/);
  assert.equal(bars().length, 12);
});

test("the legend lists the configs in order", () => {
  render(<MetricChart k={5} configs={CONFIGS} overall={OVERALL} />);
  const items = within(screen.getByRole("list", { name: "Legend" })).getAllByRole("listitem");
  assert.deepEqual(
    items.map((i) => i.textContent),
    CONFIGS,
  );
});

test("the Table view shows the same numbers, and a compared run adds a delta column per metric", () => {
  const other = { ...OVERALL, hybrid: { ...OVERALL.hybrid, recall: 0.9575 } };
  render(<MetricChart k={5} configs={CONFIGS} overall={OVERALL} compare={{ label: "15 Oct", overall: other }} />);
  fireEvent.click(screen.getByRole("radio", { name: "Table" }));
  assert.equal(screen.queryByRole("img"), null);
  const table = screen.getByRole("table");
  const row = within(table).getByRole("row", { name: /^hybrid/ });
  const cells = within(row)
    .getAllByRole("cell")
    .map((c) => c.textContent);
  assert.deepEqual(cells.slice(0, 4), ["100%", "0.99", "0.43", "0.90"]);
  assert.equal(cells[5], "+0.03", "recall vs 15 Oct");
  assert.ok(within(table).getByRole("columnheader", { name: "Recall vs 15 Oct" }));
});

test("the groups are laid out for the measured plot width, not the Figma default", async () => {
  let callback;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb) {
        callback = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  render(<MetricChart k={5} configs={CONFIGS} overall={OVERALL} />);
  await act(async () => callback([{ contentRect: { width: 700 } }]));
  const last = bars()[15];
  assert.equal(Number(last.getAttribute("x")) + Number(last.getAttribute("width")), 700);
  assert.equal(screen.getByRole("img").getAttribute("width"), "700");
  vi.unstubAllGlobals();
});
