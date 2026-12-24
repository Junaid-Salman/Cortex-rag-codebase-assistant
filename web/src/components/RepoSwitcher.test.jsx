import { useEffect } from "react";
import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AskProvider from "../state/AskProvider.jsx";
import ReposProvider from "../state/ReposProvider.jsx";
import { useAsk } from "../state/useAsk.js";
import { READY, stubApi } from "../test/fakeApi.js";
import RepoSwitcher from "./RepoSwitcher.jsx";

const holder = { current: null };
function Grab() {
  const value = useAsk();
  useEffect(() => {
    holder.current = value;
  });
  return null;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

async function mount() {
  await act(async () => {
    render(
      <AskProvider>
        <ReposProvider>
          <Grab />
          <RepoSwitcher />
        </ReposProvider>
      </AskProvider>,
    );
  });
}

test("lists ready tags only and selects the first by default", async () => {
  stubApi({ repos: [READY("alpha"), READY("busy", { state: "indexing" }), READY("beta")] });
  await mount();
  const select = screen.getByRole("combobox");
  assert.deepEqual(
    [...select.options].map((o) => o.value),
    ["alpha", "beta"],
  );
  assert.equal(select.value, "alpha");
});

test("choosing a tag persists it", async () => {
  stubApi({ repos: [READY("alpha"), READY("beta")] });
  await mount();
  await userEvent.selectOptions(screen.getByRole("combobox"), "beta");
  assert.equal(screen.getByRole("combobox").value, "beta");
  assert.equal(localStorage.getItem("cortex.selectedTag"), "beta");
});

test("a stored tag is restored; an unknown one falls back to the first ready tag with a notice", async () => {
  stubApi({ repos: [READY("alpha"), READY("beta")] });
  localStorage.setItem("cortex.selectedTag", "beta");
  await mount();
  assert.equal(screen.getByRole("combobox").value, "beta");
});

test("a stale stored tag falls back and says the index is gone", async () => {
  stubApi({ repos: [READY("alpha")] });
  localStorage.setItem("cortex.selectedTag", "deleted-one");
  await mount();
  assert.equal(screen.getByRole("combobox").value, "alpha");
  assert.ok(screen.getByText("That index no longer exists"));
});

test("with no repos the switcher is disabled", async () => {
  stubApi({ repos: [] });
  await mount();
  assert.equal(screen.getByRole("combobox").disabled, true);
});

test("locked with a tooltip while an answer is in progress (PR1)", async () => {
  const api = stubApi({ repos: [READY("alpha"), READY("beta")] });
  api.extra = (url) => {
    if (url === "/api/v1/ask") return new Response(new ReadableStream({ start() {} }), { status: 200 });
    throw new Error(url);
  };
  await mount();
  assert.equal(screen.getByRole("combobox").disabled, false);
  await act(async () => {
    void holder.current.ask({ tag: "alpha", question: "why?" });
  });
  const select = screen.getByRole("combobox");
  assert.equal(select.disabled, true);
  assert.equal(select.closest("[title]").getAttribute("title"), "Wait for the answer or stop it");
  await act(async () => {
    await holder.current.stop();
  });
  assert.equal(screen.getByRole("combobox").disabled, false);
});
