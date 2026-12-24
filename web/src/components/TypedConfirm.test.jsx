import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TypedConfirm from "./TypedConfirm.jsx";

function setup(props = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <TypedConfirm
      title="Re-index “old-demo”?"
      tag="old-demo"
      confirmLabel="Delete and re-index"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    >
      This deletes 120 chunks.
    </TypedConfirm>,
  );
  return {
    onConfirm,
    onCancel,
    input: screen.getByLabelText("Type old-demo to confirm"),
    button: screen.getByRole("button", { name: "Delete and re-index" }),
  };
}

test("the danger button is disabled until the text equals the tag exactly", async () => {
  const { input, button, onConfirm } = setup();
  assert.equal(button.disabled, true);
  for (const wrong of ["old-dem", "OLD-DEMO", "old-demo ", " old-demo", "old-demo2"]) {
    await userEvent.clear(input);
    await userEvent.type(input, wrong);
    assert.equal(button.disabled, true, `"${wrong}" must not enable it`);
  }
  await userEvent.clear(input);
  await userEvent.type(input, "old-demo");
  assert.equal(button.disabled, false);
  await userEvent.click(button);
  assert.equal(onConfirm.mock.calls.length, 1);
});

test("Enter in the field cannot confirm while the text does not match", async () => {
  const { input, onConfirm } = setup();
  await userEvent.type(input, "OLD-DEMO{Enter}");
  assert.equal(onConfirm.mock.calls.length, 0);
  fireEvent.submit(input.closest("form"));
  assert.equal(onConfirm.mock.calls.length, 0, "even a forced submit is refused");
});

test("Cancel and Esc both cancel without confirming", async () => {
  const { onCancel, onConfirm } = setup();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  assert.equal(onCancel.mock.calls.length, 2);
  assert.equal(onConfirm.mock.calls.length, 0);
});

test("the input is focused first and the body text is shown", () => {
  const { input } = setup();
  assert.equal(document.activeElement, input);
  assert.ok(screen.getByText("This deletes 120 chunks."));
});
