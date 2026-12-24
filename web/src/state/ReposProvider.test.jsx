import { useEffect } from "react";
import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import { READY, stubApi } from "../test/fakeApi.js";
import ReposProvider from "./ReposProvider.jsx";
import { useRepos } from "./useRepos.js";

// Latest context value, published from an effect (the hooks lint forbids assigning outside variables in render).
const holder = { current: null };
function Probe() {
  const value = useRepos();
  useEffect(() => {
    holder.current = value;
  });
  return <p data-testid="tags">{value.repos.map((r) => r.tag).join(",")}</p>;
}
const tags = () => screen.getByTestId("tags").textContent;
const listCalls = (api) => api.calls.filter((u) => u === "/api/v1/repos").length;

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount(props = {}) {
  await act(async () => {
    render(
      <ReposProvider {...props}>
        <Probe />
      </ReposProvider>,
    );
  });
}

test("loads the list and selects the first ready tag", async () => {
  stubApi({ repos: [READY("a"), READY("b")] });
  await mount();
  assert.equal(tags(), "a,b");
  assert.equal(holder.current.selectedTag, "a");
  assert.equal(holder.current.loaded, true);
});

test("refreshes when the window gains focus", async () => {
  const api = stubApi({ repos: [READY("a")] });
  await mount();
  api.repos = [READY("a"), READY("b")];
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  assert.equal(tags(), "a,b");
});

test("refresh() re-reads the list (used after a job ends)", async () => {
  const api = stubApi({ repos: [READY("a")] });
  await mount();
  api.repos = [READY("a"), READY("fresh")];
  await act(async () => {
    await holder.current.refresh();
  });
  assert.equal(tags(), "a,fresh");
});

test("polls every 30 s only while pollWhileVisible is set", async () => {
  vi.useFakeTimers();
  const idle = stubApi({ repos: [READY("a")] });
  await mount();
  await act(async () => vi.advanceTimersByTimeAsync(65000));
  assert.equal(listCalls(idle), 1);

  document.body.innerHTML = "";
  const polling = stubApi({ repos: [READY("a")] });
  await mount({ pollWhileVisible: true });
  await act(async () => vi.advanceTimersByTimeAsync(65000));
  assert.equal(listCalls(polling), 3);
});

test("a failed refresh keeps the last list and records the error", async () => {
  const api = stubApi({ repos: [READY("a")] });
  await mount();
  api.down = true;
  await act(async () => {
    await holder.current.refresh();
  });
  assert.equal(tags(), "a");
  assert.equal(holder.current.error.code, "API_UNREACHABLE");
});

test("selectTag persists", async () => {
  stubApi({ repos: [READY("a"), READY("b")] });
  await mount();
  act(() => holder.current.selectTag("b"));
  assert.equal(holder.current.selectedTag, "b");
  assert.equal(localStorage.getItem("cortex.selectedTag"), "b");
});
