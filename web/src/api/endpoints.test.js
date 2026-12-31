// @vitest-environment node
import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import * as api from "./endpoints.js";

afterEach(() => vi.unstubAllGlobals());

/** Stub fetch, run `fn`, return [url, init] of the single call. */
async function call(fn, response = { ok: true }) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(response), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  await fn();
  assert.equal(fetchMock.mock.calls.length, 1);
  return fetchMock.mock.calls[0];
}

test("read endpoints use the documented paths and queries", async () => {
  assert.equal((await call(() => api.health()))[0], "/api/v1/health");
  assert.equal((await call(() => api.listRepos()))[0], "/api/v1/repos");
  assert.equal((await call(() => api.getRepo("social-network")))[0], "/api/v1/repos/social-network");
  assert.equal((await call(() => api.listFiles("t")))[0], "/api/v1/repos/t/files");
  assert.equal(
    (await call(() => api.getFile("t", "routes/a b.js", { start: 3, end: 9 })))[0],
    "/api/v1/repos/t/file?path=routes%2Fa+b.js&start=3&end=9",
  );
  assert.equal((await call(() => api.getFile("t", "a.js")))[0], "/api/v1/repos/t/file?path=a.js");
  assert.equal(
    (await call(() => api.graphBySymbol("t", "verifyToken")))[0],
    "/api/v1/repos/t/graph?symbol=verifyToken",
  );
  assert.equal((await call(() => api.graphByFile("t", "src/a.js")))[0], "/api/v1/repos/t/graph?file=src%2Fa.js");
  assert.equal((await call(() => api.askStatus()))[0], "/api/v1/ask/status");
  assert.equal((await call(() => api.listJobs()))[0], "/api/v1/index-jobs");
  assert.equal((await call(() => api.getJob("j 1")))[0], "/api/v1/index-jobs/j%201");
});

test("a tag is encoded as one path segment", async () => {
  assert.equal((await call(() => api.getRepo("../x")))[0], "/api/v1/repos/..%2Fx");
});

test("write endpoints send the documented JSON bodies", async () => {
  let [url, init] = await call(() => api.attachRepo({ tag: "t", repoPath: "/r", replace: "t" }));
  assert.equal(url, "/api/v1/repos");
  assert.equal(init.method, "POST");
  assert.deepEqual(JSON.parse(init.body), { tag: "t", repoPath: "/r", replace: "t" });

  [url, init] = await call(() => api.startJob({ repoPath: "/r", name: "n", chunker: "naive" }), { job: {} });
  assert.equal(url, "/api/v1/index-jobs");
  assert.deepEqual(JSON.parse(init.body), { repoPath: "/r", name: "n", chunker: "naive" });

  [url, init] = await call(() => api.cancelJob("j1"), { job: {} });
  assert.equal(url, "/api/v1/index-jobs/j1");
  assert.equal(init.method, "DELETE");
  assert.equal(init.body, undefined);
});

test("cancelAsk sends a JSON body with or without an askId", async () => {
  let [url, init] = await call(() => api.cancelAsk("a1"));
  assert.equal(url, "/api/v1/ask/cancel");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(init.body), { askId: "a1" });

  [, init] = await call(() => api.cancelAsk());
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(init.body), {});
});

test("startAsk posts tag, question and promptVersion and streams events", async () => {
  const fetchMock = vi.fn(async () => new Response('event: token\ndata: {"text":"x"}\n\n', { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  const events = [];
  await api.startAsk(
    { tag: "t", question: "why?", promptVersion: "legacy" },
    { onEvent: (e, d) => events.push([e, d]) },
  );
  const [url, init] = fetchMock.mock.calls[0];
  assert.equal(url, "/api/v1/ask");
  assert.deepEqual(JSON.parse(init.body), { tag: "t", question: "why?", promptVersion: "legacy" });
  assert.deepEqual(events, [["token", { text: "x" }]]);
});

test("jobEvents opens a GET stream on the job's events path", async () => {
  const fetchMock = vi.fn(async () => new Response("", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  await api.jobEvents("j1", { onEvent() {} });
  assert.equal(fetchMock.mock.calls[0][0], "/api/v1/index-jobs/j1/events");
});

test("eval routes use the documented paths and encode ids as one segment (Lab)", async () => {
  assert.equal((await call(() => api.listEvalRuns()))[0], "/api/v1/eval/runs");
  assert.equal(
    (await call(() => api.getEvalRun("eval-2026-10-16T11-54-48-975Z")))[0],
    "/api/v1/eval/runs/eval-2026-10-16T11-54-48-975Z",
  );
  assert.equal((await call(() => api.getEvalRun("../x")))[0], "/api/v1/eval/runs/..%2Fx");
  assert.equal((await call(() => api.getEvalDataset()))[0], "/api/v1/eval/dataset");
  assert.equal((await call(() => api.listAnswerSets()))[0], "/api/v1/eval/answers");
  assert.equal((await call(() => api.getAnswerSet("answers-cited")))[0], "/api/v1/eval/answers/answers-cited");
  assert.equal((await call(() => api.getAnswerSet("a/b?c")))[0], "/api/v1/eval/answers/a%2Fb%3Fc");
  assert.equal((await call(() => api.getEvalReview()))[0], "/api/v1/eval/review");
});
