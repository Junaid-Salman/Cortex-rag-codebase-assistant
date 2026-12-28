import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { clearEvalCache } from "../lib/evalCache.js";
import { REVIEW_TEXT } from "../test/fakeEval.js";
import LabReview from "./LabReview.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const flush = () => act(async () => {});

function stub(response) {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      calls.push(url);
      if (url !== "/api/v1/eval/review") throw new Error(url);
      return response();
    }),
  );
  return calls;
}

beforeEach(() => clearEvalCache());
afterEach(() => vi.unstubAllGlobals());

test("the whole review renders: the hand-written note, headings, bold defect codes, inline code, the table", async () => {
  stub(() => json({ text: REVIEW_TEXT }));
  const { container } = render(<LabReview />);
  await flush();
  assert.ok(screen.getByText("Manual review, written by hand and shown exactly as written, caveats included."));
  assert.ok(screen.getByRole("heading", { level: 2, name: "Answer review" }));
  assert.ok(screen.getByRole("heading", { level: 3, name: "Per-answer results" }));
  assert.ok(screen.getByText("Caveat: one repo, one sample.", { exact: false }), "the caveats are shown as written");
  const table = screen.getByRole("table");
  assert.deepEqual(
    within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent),
    ["id", "legacy defects", "cited defects"],
  );
  assert.equal(within(table).getAllByRole("row").length, 3);
  assert.deepEqual(
    [...container.querySelectorAll("td strong")].map((s) => s.textContent),
    ["WL", "OQ", "SP", "OQ", "SP"],
  );
  assert.ok([...container.querySelectorAll("code")].some((c) => c.textContent === "jwt.verify"));
});

test("HTML in the review stays text", async () => {
  stub(() => json({ text: REVIEW_TEXT }));
  const { container } = render(<LabReview />);
  await flush();
  assert.equal(container.querySelector("img"), null);
  assert.equal(container.querySelector("script"), null);
  assert.ok(screen.getByText(/<img src=x onerror=alert\(1\)>/));
});

test("a missing review.md (404) says 'No review notes yet'", async () => {
  stub(() => json({ error: { code: "NOT_FOUND", message: "No such item.", hint: null } }, 404));
  render(<LabReview />);
  await flush();
  assert.ok(screen.getByRole("heading", { name: "No review notes yet" }));
  assert.equal(screen.queryByRole("button", { name: "Try again" }), null);
});

test("any other failure is an error card, and Try again refetches", async () => {
  let fail = true;
  const calls = stub(() =>
    fail ? json({ error: { code: "INTERNAL", message: "boom", hint: null } }, 500) : json({ text: REVIEW_TEXT }),
  );
  render(<LabReview />);
  await flush();
  assert.ok(screen.getByText("Something broke inside Cortex"));
  fail = false;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  assert.equal(calls.length, 2);
  assert.ok(screen.getByRole("table"));
});
