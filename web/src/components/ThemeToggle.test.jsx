import { test, beforeEach } from "vitest";
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ThemeToggle from "./ThemeToggle.jsx";

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test("defaults to light and writes data-theme on <html>", () => {
  render(<ThemeToggle />);
  assert.equal(document.documentElement.dataset.theme, "light");
  assert.equal(screen.getByRole("switch").getAttribute("aria-checked"), "false");
});

test("toggling switches to dark, persists it, and toggles back", async () => {
  render(<ThemeToggle />);
  const toggle = screen.getByRole("switch");
  await userEvent.click(toggle);
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(localStorage.getItem("cortex.theme"), "dark");
  assert.equal(toggle.getAttribute("aria-checked"), "true");
  await userEvent.click(toggle);
  assert.equal(document.documentElement.dataset.theme, "light");
  assert.equal(localStorage.getItem("cortex.theme"), "light");
});

test("a stored dark theme is restored on load", () => {
  localStorage.setItem("cortex.theme", "dark");
  render(<ThemeToggle />);
  assert.equal(document.documentElement.dataset.theme, "dark");
});
