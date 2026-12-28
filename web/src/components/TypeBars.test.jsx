import { test } from "vitest";
import assert from "node:assert/strict";
import { fireEvent, render, screen, within } from "@testing-library/react";
import TypeBars from "./TypeBars.jsx";

const BY_TYPE = {
  semantic: { naive: { n: 8, recall: 0.5 }, hybrid: { n: 8, recall: 1 } },
  structural: { naive: { n: 8, recall: 0.25 }, hybrid: { n: 8, recall: 0 } },
};
const props = { types: ["semantic", "structural"], configs: ["naive", "hybrid"], byType: BY_TYPE };

test("headers carry the question count; every row prints its value; fills are value * 220 on a track", () => {
  render(<TypeBars {...props} />);
  const img = screen.getByRole("img");
  const texts = [...img.querySelectorAll("text")].map((t) => t.textContent);
  assert.ok(texts.includes("semantic · 8"));
  assert.ok(texts.includes("structural · 8"));
  assert.deepEqual(
    texts.filter((t) => /^\d\.\d\d$/.test(t)),
    ["0.50", "1.00", "0.25", "0.00"],
  );
  const widths = [...img.querySelectorAll("rect[data-config]")].map((r) => Number(r.getAttribute("width")));
  assert.deepEqual(widths, [110, 220, 55, 0]);
  assert.equal(img.querySelectorAll("rect:not([data-config])").length, 4, "one track per row");
});

test("the aria-label names every value", () => {
  render(<TypeBars {...props} />);
  assert.match(
    screen.getByRole("img").getAttribute("aria-label"),
    /semantic · 8: naive 0\.50, hybrid 1\.00; structural · 8: naive 0\.25, hybrid 0\.00/,
  );
});

test("a missing value draws no bar and no NaN; the table view has the same numbers", () => {
  render(<TypeBars {...props} byType={{ semantic: { naive: { n: 8, recall: 0.5 } }, structural: {} }} />);
  assert.doesNotMatch(document.body.innerHTML, /NaN/);
  fireEvent.click(screen.getByRole("radio", { name: "Table" }));
  const row = within(screen.getByRole("table")).getByRole("row", { name: /^semantic/ });
  assert.deepEqual(
    within(row)
      .getAllByRole("cell")
      .map((c) => c.textContent),
    ["0.50", "\u2014"],
  );
});
