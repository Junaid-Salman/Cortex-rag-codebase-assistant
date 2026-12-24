import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Dialog from "./Dialog.jsx";

function Harness({ onClose }) {
  return (
    <>
      <button>opener</button>
      <Dialog title="Sure?" onClose={onClose}>
        <button>first</button>
        <button>last</button>
      </Dialog>
    </>
  );
}

test("is a labelled modal dialog and focus moves into it", () => {
  render(<Harness onClose={() => {}} />);
  const dialog = screen.getByRole("dialog", { name: "Sure?" });
  assert.equal(dialog.getAttribute("aria-modal"), "true");
  assert.equal(document.activeElement.textContent, "first");
});

test("Tab and Shift+Tab stay inside the dialog", async () => {
  render(<Harness onClose={() => {}} />);
  await userEvent.tab();
  assert.equal(document.activeElement.textContent, "last");
  await userEvent.tab();
  assert.equal(document.activeElement.textContent, "first", "wraps forward");
  await userEvent.tab({ shift: true });
  assert.equal(document.activeElement.textContent, "last", "wraps backward");
});

test("Esc closes, and focus returns to the opener on unmount", async () => {
  const onClose = vi.fn();
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const view = render(
    <Dialog title="x" onClose={onClose}>
      <button>ok</button>
    </Dialog>,
  );
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  assert.equal(onClose.mock.calls.length, 1);
  view.unmount();
  assert.equal(document.activeElement, opener);
  opener.remove();
});
