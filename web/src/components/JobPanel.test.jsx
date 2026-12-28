import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import JobsProvider from "../state/JobsProvider.jsx";
import ReposProvider from "../state/ReposProvider.jsx";
import { JOB, stubJobsApi } from "../test/fakeJobs.js";
import JobPanel from "./JobPanel.jsx";

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount(job, onRetry) {
  const api = stubJobsApi();
  api.jobs = job ? [job] : [];
  render(
    <ReposProvider>
      <JobsProvider>
        <JobPanel onRetry={onRetry} />
      </JobsProvider>
    </ReposProvider>,
  );
  await act(async () => vi.advanceTimersByTimeAsync(0));
  return api;
}

test("nothing is shown without a job", async () => {
  await mount(null);
  assert.equal(screen.queryByRole("region", { name: "Index job" }), null);
});

test("a running job: title, step rows, 'Step n of N' bar (no percentage), log box, elapsed time", async () => {
  await mount(
    JOB({
      stage: "embedding",
      stats: { files: 87, chunks: 412 },
      startedAt: new Date(Date.now() - 72000).toISOString(),
    }),
  );
  assert.ok(screen.getByRole("heading", { name: "Indexing my-api" }));
  assert.ok(screen.getByText("AST + graph · started 1 min 12 s ago"));
  assert.ok(screen.getByText("Step 2 of 4"));
  const bar = screen.getByRole("progressbar");
  assert.equal(bar.getAttribute("aria-valuenow"), "1");
  assert.equal(bar.getAttribute("aria-valuemax"), "4");
  assert.equal(document.body.textContent.includes("%"), false);
  assert.ok(screen.getByText("87 files found"));
  assert.ok(screen.getByText("412 chunks · usually the slowest step"));
  assert.ok(screen.getByLabelText("Job log").textContent.includes("Found 87 files"));
  assert.ok(screen.getByRole("button", { name: "Cancel job" }));
});

test("a naive job has three steps and no graph row", async () => {
  await mount(JOB({ chunker: "naive", tag: "x-naive", stage: "embedding" }));
  assert.ok(screen.getByText("Step 2 of 3"));
  assert.equal(screen.queryByText("Building the code graph"), null);
  assert.ok(screen.getByText("Text split · started 0 s ago"));
});

test("a failed job marks the failing step, shows stderr, and offers Try again", async () => {
  const onRetry = vi.fn();
  await mount(
    JOB({
      status: "failed",
      stage: "embedding",
      endedAt: new Date().toISOString(),
      stderrTail: ["Error: Ollama refused"],
      logTail: ["noise"],
    }),
    onRetry,
  );
  assert.ok(screen.getByRole("heading", { name: "Indexing my-api failed" }));
  const failing = screen.getByText(/Embedding chunks/).closest("li");
  assert.equal(failing.dataset.state, "failed");
  assert.equal(screen.getByText("Scanning files").closest("li").dataset.state, "done");
  assert.equal(screen.getByText("Saving chunks").closest("li").dataset.state, "pending");
  assert.ok(screen.getByLabelText("Job log").textContent.includes("Ollama refused"));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  assert.equal(onRetry.mock.calls[0][0].id, "j1");
});

test("a cancelled job marks the current step stopped and has no Cancel button", async () => {
  await mount(JOB({ status: "cancelled", stage: "embedding", endedAt: new Date().toISOString() }));
  assert.ok(screen.getByRole("heading", { name: "Indexing my-api stopped" }));
  assert.equal(screen.getByText(/Embedding chunks/).closest("li").dataset.state, "stopped");
  assert.equal(screen.queryByRole("button", { name: "Cancel job" }), null);
});

test("a succeeded job shows everything done and can be closed", async () => {
  await mount(
    JOB({
      status: "succeeded",
      stage: "done",
      stats: { files: 87, chunks: 412, graphRows: 1500 },
      endedAt: new Date().toISOString(),
    }),
  );
  assert.ok(screen.getByRole("heading", { name: "Indexed my-api" }));
  for (const li of screen.getAllByRole("listitem")) assert.equal(li.dataset.state, "done");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  assert.equal(screen.queryByRole("region", { name: "Index job" }), null);
});

test("Cancel job asks first ('left partial'), Keep running sends nothing, confirming sends DELETE and shows the partial note", async () => {
  const api = await mount(JOB({ stage: "embedding" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel job" }));
  const dialog = screen.getByRole("dialog", { name: "Cancel this job?" });
  assert.ok(within(dialog).getByText(/left partial/));
  fireEvent.click(within(dialog).getByRole("button", { name: "Keep running" }));
  assert.deepEqual(api.deletes, []);
  fireEvent.click(screen.getByRole("button", { name: "Cancel job" }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel job" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.deepEqual(api.deletes, ["j1"]);
  assert.ok(screen.getByText("The last job was cancelled — re-index to finish it."));
  assert.ok(screen.getByRole("heading", { name: "Indexing my-api stopped" }));
});

test("DI-12: a cancel refused with JOB_NOT_RUNNING shows Cortex's copy, not the API's message", async () => {
  const api = await mount(JOB({ stage: "embedding" }));
  api.cancelResponse = () =>
    new Response(JSON.stringify({ error: { code: "JOB_NOT_RUNNING", message: "raw: not running", hint: null } }), {
      status: 409,
    });
  fireEvent.click(screen.getByRole("button", { name: "Cancel job" }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel job" }));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.ok(screen.getByText("That job already finished"));
  assert.ok(screen.getByText("There is nothing left to cancel."));
  assert.equal(screen.queryByText("raw: not running"), null);
});
