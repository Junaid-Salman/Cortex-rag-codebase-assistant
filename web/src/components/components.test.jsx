import { test } from "vitest";
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import Badge from "./Badge.jsx";
import Button from "./Button.jsx";
import Chip from "./Chip.jsx";
import LensSpinner from "./LensSpinner.jsx";
import StateCard from "./StateCard.jsx";
import { PlusIcon } from "./icons/index.js";

test("Button renders its icon and label, defaults to type=button, and can be disabled", () => {
  render(
    <Button variant="secondary" icon={<PlusIcon />} disabled>
      Attach
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Attach" });
  assert.equal(button.getAttribute("type"), "button");
  assert.equal(button.disabled, true);
  assert.ok(button.querySelector("svg"));
});

test("Badge and Chip show their text; the chip dot is decorative", () => {
  render(
    <>
      <Badge variant="vector">vector #1</Badge>
      <Chip>auth.js:3-18</Chip>
    </>,
  );
  assert.ok(screen.getByText("vector #1"));
  const chip = screen.getByRole("button", { name: "auth.js:3-18" });
  assert.equal(chip.querySelector("span").getAttribute("aria-hidden"), "true");
});

test("LensSpinner is decorative and sized", () => {
  const { container } = render(<LensSpinner size={24} />);
  const lens = container.firstChild;
  assert.equal(lens.getAttribute("aria-hidden"), "true");
  assert.equal(lens.style.width, "24px");
});

test("StateCard renders title, body and actions", () => {
  render(
    <StateCard title="Point Cortex at a codebase" actions={<Button>Index your first repo</Button>}>
      Pick a folder.
    </StateCard>,
  );
  assert.ok(screen.getByRole("heading", { name: "Point Cortex at a codebase" }));
  assert.ok(screen.getByText("Pick a folder."));
  assert.ok(screen.getByRole("button", { name: "Index your first repo" }));
});
