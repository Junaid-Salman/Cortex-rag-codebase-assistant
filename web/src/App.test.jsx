import { test } from "vitest";
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import App from "./App.jsx";

test("renders the Cortex heading", () => {
  render(<App />);
  assert.ok(screen.getByRole("heading", { name: "Cortex" }));
});
