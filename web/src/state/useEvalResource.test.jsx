import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { clearEvalCache, loadEval, reloadEval } from "../lib/evalCache.js";
import { useEvalResource } from "./useEvalResource.js";

beforeEach(() => clearEvalCache());
afterEach(() => vi.restoreAllMocks());

/** Shows `key`'s status and data; `load` is counted by the caller. */
function Show({ id, k, load }) {
  const r = useEvalResource(k, load);
  return (
    <div>
      <p data-testid={id}>
        {r.status === "ready" ? `ready:${r.data}` : r.status === "error" ? `error:${r.error.message}` : r.status}
      </p>
      <button onClick={r.retry}>retry {id}</button>
    </div>
  );
}
const text = (id) => screen.getByTestId(id).textContent;
const flush = () => act(async () => {});

/** A loader that counts calls and answers with the next scripted outcome. */
function counted(outcomes) {
  const fn = vi.fn(async () => {
    const next = outcomes.length > 1 ? outcomes.shift() : outcomes[0];
    if (next instanceof Error) throw next;
    return next;
  });
  return fn;
}

test("two consumers mounting together on one key make exactly one request", async () => {
  const load = counted(["data"]);
  render(
    <>
      <Show id="a" k="runs" load={load} />
      <Show id="b" k="runs" load={load} />
    </>,
  );
  assert.equal(text("a"), "loading");
  await flush();
  assert.equal(load.mock.calls.length, 1);
  assert.equal(text("a"), "ready:data");
  assert.equal(text("b"), "ready:data");
});

test("a cache hit renders ready at once without fetching", async () => {
  await loadEval("dataset", async () => "cached");
  const load = counted(["fresh"]);
  render(<Show id="a" k="dataset" load={load} />);
  assert.equal(text("a"), "ready:cached", "ready on the first render");
  await flush();
  assert.equal(load.mock.calls.length, 0);
});

test("an error is shown and Try again refetches (errors are never cached)", async () => {
  const load = counted([new Error("boom"), "second"]);
  render(<Show id="a" k="runs" load={load} />);
  await flush();
  assert.equal(text("a"), "error:boom");
  fireEvent.click(screen.getByText("retry a"));
  await flush();
  assert.equal(load.mock.calls.length, 2);
  assert.equal(text("a"), "ready:second");
});

test("reloadEval with two mounted keys refetches each key exactly once and both show the new data", async () => {
  let version = 1;
  const loadA = vi.fn(async () => `A${version}`);
  const loadB = vi.fn(async () => `B${version}`);
  render(
    <>
      <Show id="a" k="a" load={loadA} />
      <Show id="b" k="b" load={loadB} />
    </>,
  );
  await flush();
  assert.equal(text("a"), "ready:A1");
  assert.equal(text("b"), "ready:B1");
  version = 2;
  await act(async () => reloadEval());
  assert.equal(loadA.mock.calls.length, 2);
  assert.equal(loadB.mock.calls.length, 2);
  assert.equal(text("a"), "ready:A2");
  assert.equal(text("b"), "ready:B2");
});

test("a null key is idle and never loads", async () => {
  const load = counted(["x"]);
  render(<Show id="a" k={null} load={load} />);
  await flush();
  assert.equal(text("a"), "idle");
  assert.equal(load.mock.calls.length, 0);
});

test("unmounting during a pending load logs nothing, and the data still lands in the cache for the next mount", async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  let release;
  const load = vi.fn(() => new Promise((resolve) => (release = () => resolve("late"))));
  const view = render(<Show id="a" k="slow" load={load} />);
  await flush();
  view.unmount();
  await act(async () => release());
  assert.equal(spy.mock.calls.length, 0);
  const again = counted(["fresh"]);
  render(<Show id="a" k="slow" load={again} />);
  assert.equal(text("a"), "ready:late");
  assert.equal(again.mock.calls.length, 0);
});
