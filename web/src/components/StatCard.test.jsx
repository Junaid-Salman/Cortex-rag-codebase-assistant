import { test } from "vitest";
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import StatCard from "./StatCard.jsx";

test("label, value and a delta line against naive with its tone", () => {
  render(<StatCard label="Recall · hybrid" value="0.99" delta={{ text: "+0.16", tone: "success" }} />);
  assert.ok(screen.getByText("Recall · hybrid"));
  assert.ok(screen.getByText("0.99"));
  assert.equal(screen.getByText("+0.16 vs naive").dataset.tone, "success");
});

test("'same as naive' is not suffixed again, a drop is danger with U+2212", () => {
  const { rerender } = render(
    <StatCard label="Hit rate · hybrid" value="100%" delta={{ text: "same as naive", tone: "muted" }} />,
  );
  assert.equal(screen.getByText("same as naive").dataset.tone, "muted");
  rerender(<StatCard label="MRR · hybrid" value="0.90" delta={{ text: "\u22120.05", tone: "danger" }} />);
  assert.equal(screen.getByText("\u22120.05 vs naive").dataset.tone, "danger");
});

test("a compared run adds a second line; no delta means no line", () => {
  render(
    <StatCard
      label="Recall · hybrid"
      value="0.99"
      delta={null}
      compare={{ text: "+0.00", tone: "muted" }}
      compareLabel="15 Oct"
    />,
  );
  assert.ok(screen.getByText("vs 15 Oct: +0.00"));
  assert.equal(screen.queryByText(/vs naive/), null);
});
