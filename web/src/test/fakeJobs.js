import { vi } from "vitest";
import { stubApi } from "./fakeApi.js";

const enc = new TextEncoder();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
export const envelope = (code, status, extra = {}) =>
  json({ error: { code, message: `${code} message`, hint: null, ...extra } }, status);

export const JOB = (over = {}) => ({
  id: "j1",
  tag: "my-api",
  name: "my-api",
  chunker: "ast",
  repoPath: "/home/u/my-api",
  status: "running",
  stage: "scanning",
  stats: { files: 87, chunks: 0, graphRows: 0 },
  startedAt: new Date().toISOString(),
  endedAt: null,
  exitCode: null,
  stderrTail: [],
  logTail: ["Found 87 files in /home/u/my-api"],
  warnings: [],
  ...over,
});

/**
 * `stubApi` plus the index-job routes. Mutable knobs on the returned object:
 * `jobs` (GET /index-jobs), `byId` (GET /index-jobs/:id), `post(body)` -> Response for POST /index-jobs,
 * `events(id, n)` -> Response for the nth subscription (default: an open scripted stream, see `streams`),
 * `cancelResponse`. Records: `posts` (bodies), `subscriptions` (ids), `deletes` (ids).
 */
export function stubJobsApi(opts) {
  const api = stubApi(opts);
  api.jobs = [];
  api.byId = {};
  api.posts = [];
  api.subscriptions = [];
  api.deletes = [];
  api.streams = []; // one per default subscription: { id, send(event, data), close() }
  api.created = 0;
  api.post = (body) =>
    json(
      {
        job: JOB({
          id: `new${++api.created}`,
          name: body.name,
          tag: body.chunker === "naive" ? `${body.name}-naive` : body.name,
          chunker: body.chunker ?? "ast",
          repoPath: body.repoPath,
        }),
      },
      202,
    );
  api.events = null;
  api.cancelResponse = (id) =>
    json({
      job: JOB({ id, status: "cancelled", stage: "embedding", endedAt: new Date().toISOString() }),
      warnings: ["PARTIAL_TAG"],
    });

  api.extra = (url, init) => {
    const method = init?.method ?? "GET";
    if (url === "/api/v1/index-jobs" && method === "POST") {
      const body = JSON.parse(init.body);
      api.posts.push(body);
      return api.post(body);
    }
    let m = /^\/api\/v1\/index-jobs\/([^/]+)\/events$/.exec(url);
    if (m) {
      const id = decodeURIComponent(m[1]);
      api.subscriptions.push(id);
      if (api.events) return api.events(id, api.subscriptions.filter((s) => s === id).length);
      let controller;
      const body = new ReadableStream({
        start(c) {
          controller = c;
        },
      });
      api.streams.push({
        id,
        send: (event, data) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
        // Several events in ONE chunk, as a busy server can deliver them.
        sendMany: (events) =>
          controller.enqueue(
            enc.encode(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("")),
          ),
        close: () => controller.close(),
      });
      return new Response(body);
    }
    m = /^\/api\/v1\/index-jobs\/([^/]+)$/.exec(url);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (method === "DELETE") {
        api.deletes.push(id);
        return api.cancelResponse(id);
      }
      return api.byId[id] ? json({ job: api.byId[id] }) : envelope("NOT_FOUND", 404);
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  api.countCalls = (matcher) => api.calls.filter((u) => matcher.test(u)).length;
  return api;
}

export { vi };
