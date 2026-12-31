import { test, beforeEach, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { useEffect } from "react";
import { act, render, screen } from "@testing-library/react";
import { READY } from "../test/fakeApi.js";
import { JOB, envelope, stubJobsApi } from "../test/fakeJobs.js";
import { fileCache, symbolCache } from "../lib/codeCache.js";
import { loadIntents } from "../lib/twinIntents.js";
import JobsProvider from "./JobsProvider.jsx";
import ReposProvider from "./ReposProvider.jsx";
import { useJobs } from "./useJobs.js";

const holder = { current: null };
function Probe() {
  const value = useJobs();
  useEffect(() => {
    holder.current = value;
  });
  return <p data-testid="job">{value.job ? `${value.job.id}:${value.job.status}:${value.job.stage}` : "none"}</p>;
}
const jobText = () => screen.getByTestId("job").textContent;
const flush = () => act(async () => vi.advanceTimersByTimeAsync(0));
const advance = (ms) => act(async () => vi.advanceTimersByTimeAsync(ms));

async function mount() {
  const view = render(
    <ReposProvider>
      <JobsProvider>
        <Probe />
      </JobsProvider>
    </ReposProvider>,
  );
  await flush();
  return view;
}
const send = (api, i, event, data) =>
  act(async () => {
    api.streams[i].send(event, data);
    await vi.advanceTimersByTimeAsync(0);
  });
const reposCalls = (api) => api.countCalls(/^\/api\/v1\/repos$/);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a running job is picked up on mount and the replayed first progress event is applied", async () => {
  const api = stubJobsApi({ repos: [READY("a")] });
  api.jobs = [JOB({ stage: "scanning" })];
  await mount();
  assert.deepEqual(api.subscriptions, ["j1"]);
  assert.equal(jobText(), "j1:running:scanning");
  await send(api, 0, "progress", JOB({ stage: "embedding" }));
  assert.equal(jobText(), "j1:running:embedding");
  assert.equal(holder.current.running, true);
});

test("a finished newest job is shown but not subscribed", async () => {
  const api = stubJobsApi();
  api.jobs = [JOB({ status: "succeeded", stage: "done" })];
  await mount();
  assert.equal(api.subscriptions.length, 0);
  assert.equal(jobText(), "j1:succeeded:done");
});

test("a dropped stream is re-subscribed with backoff only while the job is running", async () => {
  const api = stubJobsApi();
  api.jobs = [JOB()];
  await mount();
  await act(async () => {
    api.streams[0].close();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(api.subscriptions.length, 1, "not immediately");
  await advance(1000);
  assert.equal(api.subscriptions.length, 2, "after 1 s");
  await act(async () => {
    api.streams[1].close();
    await vi.advanceTimersByTimeAsync(0);
  });
  await advance(1000);
  assert.equal(api.subscriptions.length, 2, "the next wait is longer than 1 s");
  await advance(1000);
  assert.equal(api.subscriptions.length, 3, "after 2 s");
});

test("after `end` the stream is never re-subscribed, and the repo list is refreshed", async () => {
  const api = stubJobsApi({ repos: [READY("a")] });
  api.jobs = [JOB()];
  await mount();
  const before = reposCalls(api);
  await send(api, 0, "end", JOB({ status: "succeeded", stage: "done", endedAt: new Date().toISOString() }));
  await act(async () => {
    api.streams[0].close();
    await vi.advanceTimersByTimeAsync(0);
  });
  await advance(120000);
  assert.equal(api.subscriptions.length, 1);
  assert.equal(jobText(), "j1:succeeded:done");
  assert.equal(reposCalls(api), before + 1);
});

test("404 NOT_FOUND on the events stream (API restarted) stops retrying and refreshes /repos", async () => {
  const api = stubJobsApi({ repos: [READY("a")] });
  api.jobs = [JOB()];
  api.events = () => envelope("NOT_FOUND", 404);
  await mount();
  await advance(120000);
  assert.equal(api.subscriptions.length, 1, "no retry loop");
  assert.equal(reposCalls(api), 2, "the initial load plus exactly one refresh");
  assert.match(holder.current.note, /API restarted/);
});

test("the text-split twin starts after a succeeded AST job, once, even if `end` arrives twice", async () => {
  const api = stubJobsApi({ repos: [READY("a")] });
  await mount();
  await act(async () => {
    await holder.current.startJob({ repoPath: "/home/u/my-api", name: "my-api", chunker: "ast", twin: true });
  });
  assert.deepEqual(api.posts, [{ repoPath: "/home/u/my-api", name: "my-api", chunker: "ast" }]);
  const astId = api.subscriptions[0];
  assert.equal(loadIntents()[0].astJobId, astId);
  const ended = JOB({ id: astId, status: "succeeded", stage: "done", endedAt: new Date().toISOString() });
  await act(async () => {
    api.streams[0].sendMany([
      ["end", ended],
      ["end", ended],
    ]);
    await vi.advanceTimersByTimeAsync(0);
  });
  const naive = api.posts.filter((p) => p.chunker === "naive");
  assert.equal(naive.length, 1);
  assert.deepEqual(naive[0], { repoPath: "/home/u/my-api", name: "my-api", chunker: "naive" });
  assert.equal(naive[0].replace, undefined, "the twin never sends replace on its own");
  assert.equal(api.subscriptions.length, 2, "the twin job is followed too");
});

test("no twin when the AST job fails or is cancelled", async () => {
  const api = stubJobsApi();
  await mount();
  await act(async () => {
    await holder.current.startJob({ repoPath: "/r", name: "x", twin: true });
  });
  await send(api, 0, "end", JOB({ id: api.subscriptions[0], status: "failed", stage: "embedding" }));
  assert.equal(api.posts.filter((p) => p.chunker === "naive").length, 0);
  assert.deepEqual(loadIntents(), []);
});

test("no twin intent is stored unless it was requested, and never for a naive job", async () => {
  stubJobsApi();
  await mount();
  await act(async () => {
    await holder.current.startJob({ repoPath: "/r", name: "x", chunker: "ast", twin: false });
  });
  await act(async () => {
    await holder.current.startJob({ repoPath: "/r", name: "y", chunker: "naive", twin: true });
  });
  assert.deepEqual(loadIntents(), []);
});

test("PR3: after a reload the twin of an already-succeeded AST job starts once, and a second load does not repeat it", async () => {
  localStorage.setItem(
    "cortex.twinIntents",
    JSON.stringify([{ astJobId: "old1", name: "my-api", repoPath: "/home/u/my-api", twinStarted: false }]),
  );
  const api = stubJobsApi();
  api.byId.old1 = JOB({ id: "old1", status: "succeeded", stage: "done" });
  const first = await mount();
  assert.equal(api.posts.filter((p) => p.chunker === "naive").length, 1);
  first.unmount();
  await mount();
  assert.equal(api.posts.filter((p) => p.chunker === "naive").length, 1, "second load: no second POST");
  assert.equal(loadIntents()[0].twinStarted, true);
});

test("PR3: an intent whose AST job vanished (API restarted) is dropped with a note and no POST", async () => {
  localStorage.setItem(
    "cortex.twinIntents",
    JSON.stringify([{ astJobId: "gone", name: "my-api", repoPath: "/r", twinStarted: false }]),
  );
  const api = stubJobsApi();
  await mount();
  assert.equal(api.posts.length, 0);
  assert.deepEqual(loadIntents(), []);
  assert.match(holder.current.note, /text-split baseline was skipped/);
});

test("PR3: an intent whose AST job failed is dropped", async () => {
  localStorage.setItem(
    "cortex.twinIntents",
    JSON.stringify([{ astJobId: "bad", name: "my-api", repoPath: "/r", twinStarted: false }]),
  );
  const api = stubJobsApi();
  api.byId.bad = JOB({ id: "bad", status: "failed" });
  await mount();
  assert.equal(api.posts.length, 0);
  assert.deepEqual(loadIntents(), []);
});

test("TAG_EXISTS on the twin asks for its own confirmation, then sends replace equal to the twin's tag", async () => {
  const api = stubJobsApi();
  await mount();
  await act(async () => {
    await holder.current.startJob({ repoPath: "/r", name: "my-api", twin: true });
  });
  api.post = (body) =>
    body.chunker === "naive"
      ? envelope("TAG_EXISTS", 409, { details: { tag: "my-api-naive", chunks: 63, graphRows: 0 } })
      : JOB();
  await send(api, 0, "end", JOB({ id: api.subscriptions[0], status: "succeeded", stage: "done" }));
  assert.equal(holder.current.twinConfirm.tag, "my-api-naive");
  assert.equal(holder.current.twinConfirm.chunks, 63);
  assert.equal(api.posts.filter((p) => p.replace).length, 0);
  api.post = () =>
    new Response(JSON.stringify({ job: JOB({ id: "tw", chunker: "naive", tag: "my-api-naive" }) }), { status: 202 });
  await act(async () => {
    holder.current.confirmTwin();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(api.posts.at(-1).replace, "my-api-naive");
  assert.equal(holder.current.twinConfirm, null);
});

test("cancel sends DELETE, shows the job as cancelled with the partial note", async () => {
  const api = stubJobsApi({ repos: [READY("a")] });
  api.jobs = [JOB()];
  await mount();
  await act(async () => {
    await holder.current.cancel();
  });
  assert.deepEqual(api.deletes, ["j1"]);
  assert.equal(jobText(), "j1:cancelled:embedding");
  assert.match(holder.current.note, /cancelled — re-index to finish it/);
});

test("startJob passes API refusals through to the caller", async () => {
  const api = stubJobsApi();
  api.post = () => envelope("JOB_RUNNING", 409, { details: { tag: "x", jobId: "j9" } });
  await mount();
  let error;
  await act(async () => {
    await holder.current.startJob({ repoPath: "/r", name: "x" }).catch((e) => (error = e));
  });
  assert.equal(error.code, "JOB_RUNNING");
  assert.equal(error.details.jobId, "j9");
  assert.equal(jobText(), "none");
});

test("log events extend the log tail of the current job", async () => {
  const api = stubJobsApi();
  api.jobs = [JOB({ logTail: ["one"] })];
  await mount();
  await send(api, 0, "log", { stream: "stdout", line: "two" });
  assert.deepEqual(holder.current.job.logTail, ["one", "two"]);
});

test("M1: a job's end forgets that tag's cached files and function lists, and only that tag's", async () => {
  const api = stubJobsApi({ repos: [READY("my-api"), READY("other")] });
  api.jobs = [JOB()];
  fileCache.set("my-api\u0000a.js", { path: "a.js" });
  symbolCache.set("my-api\u0000a.js", []);
  fileCache.set("other\u0000a.js", { path: "a.js" });
  await mount();
  assert.ok(fileCache.has("my-api\u0000a.js"), "kept while the job runs");
  await send(api, 0, "end", JOB({ status: "succeeded", stage: "done", endedAt: new Date().toISOString() }));
  assert.equal(fileCache.has("my-api\u0000a.js"), false);
  assert.equal(symbolCache.has("my-api\u0000a.js"), false);
  assert.equal(fileCache.has("other\u0000a.js"), true, "other tags are untouched");
  fileCache.clear();
  symbolCache.clear();
});

test("M1: cancelling a job also forgets its tag's cached files (the rows are half written)", async () => {
  const api = stubJobsApi();
  api.jobs = [JOB()];
  fileCache.set("my-api\u0000a.js", { path: "a.js" });
  await mount();
  await act(async () => {
    await holder.current.cancel();
  });
  assert.equal(fileCache.has("my-api\u0000a.js"), false);
  fileCache.clear();
});

test("DI-12 (5): unmounting while the twin POST is pending opens no job subscription", async () => {
  const api = stubJobsApi();
  const view = await mount();
  await act(async () => {
    await holder.current.startJob({ repoPath: "/r", name: "my-api", twin: true });
  });
  let release;
  api.post = () =>
    new Promise((resolve) => {
      release = () =>
        resolve(
          new Response(JSON.stringify({ job: JOB({ id: "tw", chunker: "naive", tag: "my-api-naive" }) }), {
            status: 202,
          }),
        );
    });
  await send(api, 0, "end", JOB({ id: api.subscriptions[0], status: "succeeded", stage: "done" }));
  assert.equal(typeof release, "function", "the twin POST is in flight");
  view.unmount();
  await act(async () => {
    release();
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(api.subscriptions.length, 1, "only the AST job was ever followed");
});

test("DI-12 (1): a failed twin start keeps the ApiError itself for the screen to word", async () => {
  const api = stubJobsApi();
  await mount();
  await act(async () => {
    await holder.current.startJob({ repoPath: "/r", name: "my-api", twin: true });
  });
  api.post = () => envelope("JOB_RUNNING", 409);
  await send(api, 0, "end", JOB({ id: api.subscriptions[0], status: "succeeded", stage: "done" }));
  assert.equal(holder.current.twinError.error.code, "JOB_RUNNING");
  assert.equal(holder.current.twinError.intent.name, "my-api");
});
