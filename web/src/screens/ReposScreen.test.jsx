import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { useEffect } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import AppProviders from "../AppProviders.jsx";
import { fileCache } from "../lib/codeCache.js";
import { useAsk } from "../state/useAsk.js";
import { READY } from "../test/fakeApi.js";
import { JOB, envelope, stubJobsApi } from "../test/fakeJobs.js";
import AskScreen from "./AskScreen.jsx";
import ReposScreen from "./ReposScreen.jsx";

const holder = { current: null };
function Grab() {
  const value = useAsk();
  useEffect(() => {
    holder.current = value;
  });
  return null;
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "#/repos";
});
afterEach(() => vi.unstubAllGlobals());

async function mount(ui = <ReposScreen />) {
  render(
    <AppProviders>
      <Grab />
      {ui}
    </AppProviders>,
  );
  await act(async () => {});
}

test("lists every registered repo with its state", async () => {
  stubJobsApi({
    repos: [READY("social-network"), READY("old-demo", { state: "partial", warnings: ["PARTIAL_INDEX"] })],
  });
  await mount();
  assert.ok(screen.getByRole("heading", { name: "Your indexed code" }));
  assert.ok(screen.getByRole("article", { name: "Repository social-network" }));
  assert.ok(screen.getByRole("article", { name: "Repository old-demo" }));
  assert.ok(screen.getByText("Partial"));
});

test("no repos: the empty state, and its button focuses the folder field", async () => {
  stubJobsApi({ repos: [] });
  await mount();
  assert.ok(screen.getByRole("heading", { name: "Point Cortex at a codebase" }));
  fireEvent.click(screen.getByRole("button", { name: "Index your first repo" }));
  assert.equal(document.activeElement, screen.getByLabelText("Folder"));
});

test("Ask selects the tag and opens the Ask screen; Files opens it in file-browse mode", async () => {
  stubJobsApi({ repos: [READY("alpha"), READY("beta")] });
  await mount();
  const beta = screen.getByRole("article", { name: "Repository beta" });
  fireEvent.click(within(beta).getByRole("button", { name: "Ask" }));
  assert.equal(window.location.hash, "#/ask");
  assert.equal(localStorage.getItem("cortex.selectedTag"), "beta");
  fireEvent.click(within(beta).getByRole("button", { name: "Files" }));
  assert.equal(window.location.hash, "#/ask?files");
});

test("Ask and Files are locked on every card while an answer is in progress (PR1)", async () => {
  const api = stubJobsApi({ repos: [READY("alpha"), READY("beta")] });
  api.post = undefined;
  const base = api.extra;
  api.extra = (url, init) =>
    url === "/api/v1/ask" ? new Response(new ReadableStream({ start() {} })) : base(url, init);
  await mount();
  assert.equal(screen.getAllByRole("button", { name: "Ask" })[0].disabled, false);
  await act(async () => {
    void holder.current.ask({ tag: "alpha", question: "why?" });
  });
  for (const b of [
    ...screen.getAllByRole("button", { name: "Ask" }),
    ...screen.getAllByRole("button", { name: "Files" }),
  ]) {
    assert.equal(b.disabled, true);
  }
  await act(async () => {
    await holder.current.stop();
  });
  assert.equal(screen.getAllByRole("button", { name: "Ask" })[0].disabled, false);
});

test("Re-index on a partial card prefills the index form with that repo's folder, name and mode", async () => {
  stubJobsApi({
    repos: [
      READY("old-demo", {
        state: "partial",
        name: "old-demo",
        repoPath: "/home/u/old",
        chunker: "ast",
        warnings: ["PARTIAL_INDEX"],
      }),
    ],
  });
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Re-index" }));
  assert.equal(screen.getByLabelText("Folder").value, "/home/u/old");
  assert.equal(screen.getByLabelText("Name").value, "old-demo");
});

test("a running job appears beside the list and its repo card shows 'Step n of N'", async () => {
  const api = stubJobsApi({ repos: [READY("my-api", { state: "indexing", chunks: null, graphRows: null })] });
  api.jobs = [JOB({ stage: "embedding" })];
  await mount();
  assert.ok(screen.getByRole("region", { name: "Index job" }));
  assert.equal(screen.getAllByText("Step 2 of 4").length, 2, "job card and repo card");
});

test("Attach existing index opens the dialog", async () => {
  stubJobsApi({ repos: [READY("a")] });
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Attach existing index" }));
  assert.ok(screen.getByRole("dialog", { name: "Attach existing index" }));
});

test("the Ask screen's composer bar shows the job's 'Step n of N' while the tag is indexing (Q22)", async () => {
  const api = stubJobsApi({ repos: [READY("my-api")] });
  api.jobs = [JOB({ stage: "embedding" })];
  const base = api.extra;
  api.extra = (url, init) =>
    url === "/api/v1/ask"
      ? new Response(JSON.stringify({ error: { code: "TAG_INDEXING", message: "m", hint: null } }), { status: 409 })
      : base(url, init);
  window.location.hash = "#/ask";
  await mount(<AskScreen />);
  fireEvent.change(screen.getByRole("textbox", { name: "Question" }), { target: { value: "q" } });
  await act(async () => {
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Question" }), { key: "Enter", ctrlKey: true });
  });
  assert.ok(screen.getByText("my-api is being indexed — you can ask once it finishes"));
  assert.ok(screen.getByText("Step 2 of 4"));
});

test("M1: attaching a folder forgets that tag's cached files only", async () => {
  const api = stubJobsApi({ repos: [READY("social-network"), READY("other")] });
  const base = api.extra;
  api.extra = (url, init) => {
    if (url === "/api/v1/repos" && init?.method === "POST")
      return new Response(JSON.stringify(READY("social-network", { attached: true })), { status: 201 });
    if (url === "/api/v1/repos/social-network") return new Response(JSON.stringify(READY("social-network")));
    return base(url, init);
  };
  fileCache.set("social-network\u0000a.js", { path: "a.js" });
  fileCache.set("other\u0000a.js", { path: "a.js" });
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Attach existing index" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Index tag"), { target: { value: "social-network" } });
  fireEvent.change(within(dialog).getByLabelText("Folder"), { target: { value: "/home/u/sn" } });
  await act(async () => {
    fireEvent.click(within(dialog).getByRole("button", { name: "Attach" }));
  });
  assert.equal(screen.queryByRole("dialog"), null, "attached and closed");
  assert.equal(fileCache.has("social-network\u0000a.js"), false);
  assert.equal(fileCache.has("other\u0000a.js"), true);
  fileCache.clear();
});

test("DI-12: a failed repos load shows Cortex's copy for the code, not the API's message", async () => {
  const api = stubJobsApi({ repos: [] });
  const base = globalThis.fetch;
  vi.stubGlobal("fetch", async (url, init) => {
    if (url === "/api/v1/repos" && (init?.method ?? "GET") === "GET")
      return envelope("SUPABASE_UNAVAILABLE", 502, { message: "raw upstream text" });
    return base(url, init);
  });
  void api;
  await mount();
  assert.ok(screen.getByText("Supabase didn't answer"));
  assert.ok(screen.getByText(/free-tier project pauses after a week/));
  assert.equal(screen.queryByText("raw upstream text"), null);
});

test("DI-12: a twin that fails to start with JOB_RUNNING shows that code's copy, not the API's message", async () => {
  localStorage.setItem(
    "cortex.twinIntents",
    JSON.stringify([{ astJobId: "old1", name: "my-api", repoPath: "/home/u/my-api", twinStarted: false }]),
  );
  const api = stubJobsApi({ repos: [READY("my-api")] });
  api.byId.old1 = JOB({ id: "old1", status: "succeeded", stage: "done" });
  api.post = () => envelope("JOB_RUNNING", 409, { message: "raw: busy" });
  await mount();
  assert.ok(screen.getByText("The text-split baseline didn't start"));
  assert.ok(screen.getByText("Another index is running."));
  assert.ok(screen.getByText("Wait for it to finish, or cancel it."));
  assert.equal(screen.queryByText("raw: busy"), null);
});
