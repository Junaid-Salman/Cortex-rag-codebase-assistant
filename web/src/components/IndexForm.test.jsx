import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import JobsProvider from "../state/JobsProvider.jsx";
import ReposProvider from "../state/ReposProvider.jsx";
import { envelope, stubJobsApi } from "../test/fakeJobs.js";
import IndexForm from "./IndexForm.jsx";

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

async function mount(api, props = {}) {
  const handlers = { onViewJob: vi.fn(), onStarted: vi.fn() };
  render(
    <ReposProvider>
      <JobsProvider>
        <IndexForm {...handlers} {...props} />
      </JobsProvider>
    </ReposProvider>,
  );
  await act(async () => {});
  return handlers;
}
const fill = async (folder, name) => {
  if (folder) await userEvent.type(screen.getByLabelText("Folder"), folder);
  if (name) await userEvent.type(screen.getByLabelText("Name"), name);
};
const start = () => userEvent.click(screen.getByRole("button", { name: "Start indexing" }));

test("inline field errors before submit: relative path, uppercase name, -naive suffix; nothing is sent", async () => {
  const api = stubJobsApi();
  await mount(api);
  await fill("relative/path", "Bad Name");
  await start();
  assert.ok(screen.getByText("Use an absolute path, like /home/you/project."));
  assert.ok(screen.getByText(/Use lowercase letters, numbers, dots and dashes/));
  await userEvent.clear(screen.getByLabelText("Name"));
  await userEvent.type(screen.getByLabelText("Name"), "x-naive");
  await start();
  assert.ok(screen.getByText(/can't end in "-naive"/));
  assert.equal(api.posts.length, 0);
});

test("a valid form starts a job with folder, name and chunker, and no replace", async () => {
  const api = stubJobsApi();
  const { onStarted } = await mount(api);
  await fill("/home/u/billing", "billing-api");
  await start();
  assert.deepEqual(api.posts, [{ repoPath: "/home/u/billing", name: "billing-api", chunker: "ast" }]);
  assert.equal(onStarted.mock.calls.length, 1);
});

test("the text-split baseline checkbox shows only for Smart and is opt-in", async () => {
  const api = stubJobsApi();
  await mount(api);
  const box = screen.getByRole("checkbox", { name: "Also build a text-split baseline (for the Lab comparison)" });
  assert.equal(box.checked, false);
  await userEvent.click(screen.getByRole("radio", { name: "Simple text split" }));
  assert.equal(screen.queryByRole("checkbox"), null);
  await userEvent.click(screen.getByRole("radio", { name: "Smart (AST + graph)" }));
  assert.equal(screen.getByRole("checkbox").checked, false);
});

test("choosing the text split sends chunker naive", async () => {
  const api = stubJobsApi();
  await mount(api);
  await fill("/r", "x");
  await userEvent.click(screen.getByRole("radio", { name: "Simple text split" }));
  await start();
  assert.equal(api.posts[0].chunker, "naive");
});

test("TAG_EXISTS opens the typed confirmation; nothing is deleted until the exact tag is typed, then replace equals the tag", async () => {
  const api = stubJobsApi();
  api.post = (body) =>
    body.replace
      ? new Response(
          JSON.stringify({
            job: {
              id: "j",
              tag: body.name,
              name: body.name,
              chunker: "ast",
              repoPath: body.repoPath,
              status: "running",
              stage: "scanning",
              stats: {},
              logTail: [],
              stderrTail: [],
              startedAt: new Date().toISOString(),
            },
          }),
          { status: 202 },
        )
      : envelope("TAG_EXISTS", 409, { details: { tag: "old-demo", chunks: 120, graphRows: 0 } });
  await mount(api);
  await fill("/home/u/old", "old-demo");
  await start();
  assert.ok(await screen.findByRole("heading", { name: "Re-index “old-demo”?" }));
  assert.ok(screen.getByText(/deletes its 120 chunks and 0 graph rows/));
  assert.equal(api.posts.length, 1, "only the first, replace-less request so far");
  const danger = screen.getByRole("button", { name: "Delete and re-index" });
  assert.equal(danger.disabled, true);
  await userEvent.type(screen.getByLabelText("Type old-demo to confirm"), "old-demo");
  await userEvent.click(danger);
  assert.equal(api.posts.length, 2);
  assert.equal(api.posts[1].replace, "old-demo");
});

test("cancelling the typed confirmation sends nothing more", async () => {
  const api = stubJobsApi();
  api.post = () => envelope("TAG_EXISTS", 409, { details: { tag: "old-demo", chunks: 1, graphRows: 0 } });
  await mount(api);
  await fill("/r", "old-demo");
  await start();
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  assert.equal(api.posts.length, 1);
  assert.equal(screen.queryByRole("dialog"), null);
});

test("the twin's confirmation names the derived tag: name-naive", async () => {
  // A TAG_EXISTS for the naive chunker asks about `<name>-naive`.
  const api = stubJobsApi();
  api.post = () => envelope("TAG_EXISTS", 409, { details: { tag: "x-naive", chunks: 63, graphRows: 0 } });
  await mount(api);
  await fill("/r", "x");
  await userEvent.click(screen.getByRole("radio", { name: "Simple text split" }));
  await start();
  assert.ok(await screen.findByLabelText("Type x-naive to confirm"));
});

test("PROTECTED_TAG: no override, CLI hint shown under the name", async () => {
  const api = stubJobsApi();
  api.post = () =>
    envelope("PROTECTED_TAG", 409, { details: { tag: "social-network" }, hint: "Re-index it from the command line." });
  await mount(api);
  await fill("/r", "social-network");
  await start();
  assert.ok(await screen.findByText("The evaluation index can only be re-indexed from the CLI."));
  assert.ok(screen.getByText("Re-index it from the command line."));
  assert.equal(screen.queryByRole("dialog"), null);
});

test("JOB_RUNNING shows 'Another index is running' with View job", async () => {
  const api = stubJobsApi();
  api.post = () => envelope("JOB_RUNNING", 409, { details: { tag: "other", jobId: "j9" } });
  const { onViewJob } = await mount(api);
  await fill("/r", "x");
  await start();
  assert.ok(await screen.findByText("Another index is running."));
  fireEvent.click(screen.getByRole("button", { name: "View job" }));
  assert.equal(onViewJob.mock.calls.length, 1);
});

test("TAG_IN_USE from the index call says a question is being answered", async () => {
  const api = stubJobsApi();
  api.post = () => envelope("TAG_IN_USE", 409, { details: { tag: "x" } });
  await mount(api);
  await fill("/r", "x");
  await start();
  assert.ok(await screen.findByText("A question is being answered on x."));
  assert.equal(screen.queryByText(/is being indexed/), null);
});

test("BAD_NAME and BAD_REPO_PATH from the API appear under their fields", async () => {
  const api = stubJobsApi();
  api.post = () => envelope("BAD_REPO_PATH", 400, { message: "Not a directory." });
  await mount(api);
  await fill("/nope", "x");
  await start();
  assert.ok(await screen.findByText("Not a directory."));
  assert.equal(screen.getByLabelText("Folder").getAttribute("aria-invalid"), "true");
});

test("ORPHAN_JOB explains the leftover process", async () => {
  const api = stubJobsApi();
  api.post = () => envelope("ORPHAN_JOB", 409, { details: { pid: 4242, tag: "x" } });
  await mount(api);
  await fill("/r", "x");
  await start();
  assert.ok(await screen.findByText("An index process from an earlier run is still alive (PID 4242)."));
});

test("a prefill (Re-index / Try again) fills the fields", async () => {
  const api = stubJobsApi();
  await mount(api, { prefill: { repoPath: "/home/u/old", name: "old-demo", chunker: "naive" } });
  assert.equal(screen.getByLabelText("Folder").value, "/home/u/old");
  assert.equal(screen.getByLabelText("Name").value, "old-demo");
  assert.equal(screen.getByRole("radio", { name: "Simple text split" }).getAttribute("aria-checked"), "true");
});
