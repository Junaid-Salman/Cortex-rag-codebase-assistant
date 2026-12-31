import { test, vi, beforeEach } from "vitest";
import assert from "node:assert/strict";
import { renderHook } from "@testing-library/react";

const repos = { value: { repos: [], selectTag: vi.fn() } };
const ask = { value: { isAnswering: false, state: { tag: null } } };
vi.mock("./useRepos.js", () => ({ useRepos: () => repos.value }));
vi.mock("./useAsk.js", () => ({ useAsk: () => ask.value }));
const { useOpenInAsk } = await import("./useOpenInAsk.js");

const repo = (extra = {}) => ({
  tag: "social-network",
  registered: true,
  repoPath: "/home/u/sn",
  state: "ready",
  ...extra,
});
const status = (tag = "social-network") => renderHook(() => useOpenInAsk(tag)).result.current;

beforeEach(() => {
  repos.value = { repos: [repo()], selectTag: vi.fn() };
  ask.value = { isAnswering: false, state: { tag: null } };
});

test("ready when the tag is registered with a folder and nothing blocks it; open() selects the tag", () => {
  const link = status();
  assert.equal(link.status, "ready");
  link.open();
  assert.deepEqual(repos.value.selectTag.mock.calls, [["social-network"]]);
});

test("hidden when the tag is unknown, not registered, has no folder, or no tag is given", () => {
  repos.value.repos = [];
  assert.equal(status().status, "hidden");
  repos.value.repos = [repo({ registered: false })];
  assert.equal(status().status, "hidden");
  repos.value.repos = [repo({ repoPath: null })];
  assert.equal(status().status, "hidden");
  repos.value.repos = [repo()];
  assert.equal(status(null).status, "hidden");
});

test("indexing while the tag is indexing or partial", () => {
  for (const state of ["indexing", "partial"]) {
    repos.value.repos = [repo({ state })];
    assert.equal(status().status, state === "ready" ? "ready" : "indexing", state);
  }
});

test("busy while an answer runs on another tag, but not on the same tag (PR1)", () => {
  ask.value = { isAnswering: true, state: { tag: "other" } };
  assert.equal(status().status, "busy");
  ask.value = { isAnswering: true, state: { tag: "social-network" } };
  assert.equal(status().status, "ready");
});
