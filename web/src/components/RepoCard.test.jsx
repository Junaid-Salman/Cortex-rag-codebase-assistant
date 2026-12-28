import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import { READY } from "../test/fakeApi.js";
import RepoCard from "./RepoCard.jsx";

const handlers = () => ({ onAsk: vi.fn(), onFiles: vi.fn(), onViewJob: vi.fn(), onReindex: vi.fn() });
const mount = (repo, props = {}) => {
  const h = handlers();
  render(<RepoCard repo={repo} job={null} locked={false} {...h} {...props} />);
  return h;
};

test("a ready AST repo shows counts, date, shortened path and Files / Ask", () => {
  const h = mount(READY("social-network", { repoPath: "/home/ann/Projects/Social" }));
  assert.ok(screen.getByText("Ready"));
  assert.ok(screen.getByText("~/Projects/Social"));
  assert.ok(screen.getByText(/50 chunks · 407 graph rows · AST \+ graph · indexed 16 Oct/));
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  fireEvent.click(screen.getByRole("button", { name: "Files" }));
  assert.deepEqual(h.onAsk.mock.calls, [["social-network"]]);
  assert.deepEqual(h.onFiles.mock.calls, [["social-network"]]);
});

test("naive baseline says there is no graph; an attached tag with no date says attached", () => {
  mount(READY("x-naive", { chunker: "naive", graphRows: 0 }));
  assert.ok(screen.getByText(/no graph \(naive baseline\)/));
  assert.equal(screen.queryByText(/graph rows/), null);
});

test("attached with no index date", () => {
  mount(READY("x", { indexedAt: null, attached: true }));
  assert.ok(screen.getByText(/attached/));
});

test("the evaluation index is badged and cannot be re-indexed from here", () => {
  mount(READY("social-network", { protected: true, state: "partial", warnings: ["PARTIAL_INDEX"] }));
  assert.ok(screen.getByText("evaluation index"));
  assert.equal(screen.queryByRole("button", { name: "Re-index" }), null);
});

test("Ask and Files are disabled with a tooltip while an answer is in progress (PR1)", () => {
  const h = mount(READY("t"), { locked: true });
  const ask = screen.getByRole("button", { name: "Ask" });
  const files = screen.getByRole("button", { name: "Files" });
  assert.equal(ask.disabled, true);
  assert.equal(files.disabled, true);
  assert.equal(ask.parentElement.getAttribute("title"), "Wait for the answer or stop it");
  fireEvent.click(ask);
  assert.equal(h.onAsk.mock.calls.length, 0);
});

test("an indexing card shows 'Step n of N' progress from its job and View job", () => {
  const job = { tag: "my-api", chunker: "ast", status: "running", stage: "embedding", stats: { chunks: 412 } };
  const h = mount(READY("my-api", { state: "indexing", chunks: null, graphRows: null }), { job });
  assert.ok(screen.getByText("Step 2 of 4"));
  assert.equal(screen.getByRole("progressbar").getAttribute("aria-valuenow"), "1");
  assert.equal(screen.queryByText(/%/), null);
  assert.equal(screen.queryByRole("button", { name: "Ask" }), null);
  fireEvent.click(screen.getByRole("button", { name: "View job" }));
  assert.equal(h.onViewJob.mock.calls.length, 1);
});

test("a partial card explains itself and offers Re-index with the repo's values", () => {
  const repo = READY("old-demo", { state: "partial", warnings: ["PARTIAL_INDEX"], name: "old-demo" });
  const h = mount(repo);
  assert.ok(screen.getByText("Partial"));
  assert.ok(screen.getByText("The last job was cancelled — re-index to finish it"));
  fireEvent.click(screen.getByRole("button", { name: "Re-index" }));
  assert.equal(h.onReindex.mock.calls[0][0].tag, "old-demo");
});

test("warnings are plain words", () => {
  mount(READY("t", { warnings: ["ORPHAN_JOB", "COUNTS_UNAVAILABLE"] }));
  assert.ok(screen.getByText(/index process from an earlier run is still alive/));
  assert.ok(screen.getByText("The counts couldn't be read right now."));
});

test("a 40-character tag is truncated by CSS with the full tag in the title", () => {
  const tag = "payments-service-monorepo-backend-v2-xyz";
  mount(READY(tag));
  assert.equal(screen.getByRole("heading", { name: tag }).getAttribute("title"), tag);
});
