import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Button from "./Button.jsx";
import ErrorCard from "./ErrorCard.jsx";

test("shows Cortex's title and body for a known code, as an alert", () => {
  render(<ErrorCard error={{ code: "SUPABASE_UNAVAILABLE" }} />);
  assert.ok(screen.getByRole("alert"));
  assert.ok(screen.getByText("Supabase didn't answer"));
  assert.ok(screen.getByText(/free-tier project pauses after a week/));
});

test("a command gets a Copy button that copies exactly the command", async () => {
  const writeText = vi.fn(async () => {});
  Object.assign(navigator, { clipboard: { writeText } });
  render(<ErrorCard error={{ code: "MODEL_MISSING", details: { model: "nomic-embed-text" } }} />);
  assert.ok(screen.getByText("$ ollama pull nomic-embed-text"));
  await userEvent.click(screen.getByRole("button", { name: "Copy command ollama pull nomic-embed-text" }));
  assert.deepEqual(writeText.mock.calls, [["ollama pull nomic-embed-text"]]);
  assert.ok(screen.getByRole("button", { name: /Copy command/ }).textContent === "Copied");
});

test("an unknown code shows the API's message and hint, with the actions passed in", () => {
  render(
    <ErrorCard
      error={{ code: "NOT_IMPLEMENTED", message: "Eval data is not configured.", hint: "Start the API with it." }}
    >
      <Button>Try again</Button>
    </ErrorCard>,
  );
  assert.ok(screen.getByText("Eval data is not configured."));
  assert.ok(screen.getByText("Start the API with it."));
  assert.ok(screen.getByRole("button", { name: "Try again" }));
});

test("context picks the call-site wording: TAG_IN_USE differs between attach and index", () => {
  const error = { code: "TAG_IN_USE", details: { tag: "t" } };
  const { rerender } = render(<ErrorCard error={error} context="attach" />);
  assert.ok(screen.getByText(/t is being indexed/));
  rerender(<ErrorCard error={error} context="index" />);
  assert.ok(screen.getByText("A question is being answered on t."));
});

test("a backtick span in the copy body renders as <code>, with no literal backticks", () => {
  const { container } = render(<ErrorCard error={{ code: "API_UNREACHABLE" }} />);
  const code = container.querySelector("p code");
  assert.equal(code.textContent, "npm run api");
  assert.doesNotMatch(container.textContent, /`/);
});

test("a body without backticks renders unchanged, as plain text", () => {
  const { container } = render(<ErrorCard error={{ code: "SUPABASE_UNAVAILABLE" }} />);
  assert.equal(container.querySelector("p code"), null);
  assert.ok(
    screen.getByText("The free-tier project pauses after a week without use — wake it in the Supabase dashboard."),
  );
});
