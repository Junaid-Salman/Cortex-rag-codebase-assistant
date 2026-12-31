import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import FileList from "./FileList.jsx";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

const FILES = ["src/app.js", "routes/postRoutes.js", "routes/likeRoutes.js", "middleware/auth.js"];
async function mount(response, props = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response),
  );
  render(<FileList tag="t" onPick={vi.fn()} {...props} />);
  await act(async () => {});
}

test("lists every file and filters as you type", async () => {
  await mount(json({ tag: "t", files: FILES }));
  assert.equal(screen.getAllByRole("button").length, 4);
  assert.ok(screen.getByText("4 of 4"));
  fireEvent.change(screen.getByRole("searchbox", { name: "Filter files" }), { target: { value: "ROUTES/" } });
  assert.deepEqual(
    screen.getAllByRole("button").map((b) => b.textContent),
    ["routes/postRoutes.js", "routes/likeRoutes.js"],
  );
  assert.ok(screen.getByText("2 of 4"));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
  assert.ok(screen.getByText("No files match."));
});

test("picking a file reports a whole-file selection", async () => {
  const onPick = vi.fn();
  await mount(json({ tag: "t", files: FILES }), { onPick });
  fireEvent.click(screen.getByRole("button", { name: "middleware/auth.js" }));
  assert.deepEqual(onPick.mock.calls[0][0], { file: "middleware/auth.js", start: null, end: null });
});

test("no registered folder offers to attach it", async () => {
  const onAttach = vi.fn();
  await mount(json({ error: { code: "NO_REPO_ROOT", message: "m", hint: null } }, 409), { onAttach });
  assert.ok(screen.getByText("Attach the folder to see the code"));
  fireEvent.click(screen.getByRole("button", { name: "Attach folder" }));
  assert.equal(onAttach.mock.calls.length, 1);
});

test("other errors show Cortex's copy for the code, not the API's message (DI-12)", async () => {
  await mount(json({ error: { code: "SUPABASE_UNAVAILABLE", message: "raw upstream text", hint: "raw hint" } }, 502));
  assert.ok(screen.getByText("Couldn't list the files"));
  assert.ok(screen.getByText(/free-tier project pauses after a week/));
  assert.equal(screen.queryByText("raw upstream text"), null);
  assert.equal(screen.queryByText("raw hint"), null);
});
