import { test } from "vitest";
import assert from "node:assert/strict";
import { render, screen, within } from "@testing-library/react";
import ChartTable from "./ChartTable.jsx";

test("a real table: column headers, a row header per row, cells in order", () => {
  render(
    <ChartTable
      caption="All metrics at k = 5"
      rowHeader="Config"
      columns={["Hit rate", "Recall"]}
      rows={[
        { key: "naive", label: "naive", cells: ["100%", "0.83"] },
        { key: "hybrid", label: "hybrid", cells: ["100%", "0.99"] },
      ]}
    />,
  );
  const table = screen.getByRole("table", { name: "All metrics at k = 5" });
  assert.deepEqual(
    within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent),
    ["Config", "Hit rate", "Recall"],
  );
  const row = within(table).getByRole("row", { name: /hybrid/ });
  assert.equal(within(row).getByRole("rowheader").textContent, "hybrid");
  assert.deepEqual(
    within(row)
      .getAllByRole("cell")
      .map((c) => c.textContent),
    ["100%", "0.99"],
  );
});
