import { test, beforeEach } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { clearEvalCache, reloadEval } from "../lib/evalCache.js";
import { useEvalResources } from "./useEvalResources.js";
import { vi } from "vitest";

beforeEach(() => clearEvalCache());

function Show({ items }) {
  const all = useEvalResources(items);
  return (
    <ul>
      {all.map((r) => (
        <li key={r.key}>
          <span data-testid={r.key}>
            {r.status === "ready" ? `ready:${r.data}` : r.status === "error" ? `error:${r.error.message}` : r.status}
          </span>
          <button onClick={r.retry}>retry {r.key}</button>
        </li>
      ))}
    </ul>
  );
}
const text = (k) => screen.getByTestId(k).textContent;
const flush = () => act(async () => {});

test("each key loads once and shows its own result", async () => {
  const a = vi.fn(async () => "A");
  const b = vi.fn(async () => "B");
  render(
    <Show
      items={[
        { key: "a", load: a },
        { key: "b", load: b },
      ]}
    />,
  );
  await flush();
  assert.equal(text("a"), "ready:A");
  assert.equal(text("b"), "ready:B");
  assert.equal(a.mock.calls.length + b.mock.calls.length, 2);
});

test("a failing key shows its error and retries alone while the other stays ready", async () => {
  let fail = true;
  const a = vi.fn(async () => {
    if (fail) throw new Error("boom");
    return "A";
  });
  const b = vi.fn(async () => "B");
  render(
    <Show
      items={[
        { key: "a", load: a },
        { key: "b", load: b },
      ]}
    />,
  );
  await flush();
  assert.equal(text("a"), "error:boom");
  assert.equal(text("b"), "ready:B");
  fail = false;
  fireEvent.click(screen.getByText("retry a"));
  await flush();
  assert.equal(text("a"), "ready:A");
  assert.equal(a.mock.calls.length, 2);
  assert.equal(b.mock.calls.length, 1);
});

test("reloadEval refetches every key exactly once", async () => {
  const a = vi.fn(async () => "A");
  const b = vi.fn(async () => "B");
  render(
    <Show
      items={[
        { key: "a", load: a },
        { key: "b", load: b },
      ]}
    />,
  );
  await flush();
  await act(async () => reloadEval());
  assert.equal(a.mock.calls.length, 2);
  assert.equal(b.mock.calls.length, 2);
  assert.equal(text("a"), "ready:A");
});

test("null items fetch nothing", async () => {
  const a = vi.fn(async () => "A");
  render(<Show items={null} />);
  await flush();
  assert.equal(a.mock.calls.length, 0);
});
