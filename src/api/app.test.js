import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createApp, createRepoFileCache } from "./app.js";
import { createRegistry } from "./registry.js";
import { createJobManager } from "./jobs.js";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { Document } from "@langchain/core/documents";
import { ApiError } from "./errors.js";

const FAKE_KEY = "sbp-fake-service-key-123456";
const FAKE_URL = "https://fakeproject.supabase.co";

let tmp, repo, other;
before(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cortex-app-")));
  repo = path.join(tmp, "repo");
  other = path.join(tmp, "other");
  fs.mkdirSync(path.join(repo, "routes"), { recursive: true });
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(repo, "routes", "followRoutes.js"), "line1\nline2\nline3\nline4\n");
  fs.writeFileSync(path.join(repo, "app.js"), "const x = 1;\r\nexport default x;\r\n");
  fs.writeFileSync(path.join(repo, "big.js"), "x".repeat(1024 * 1024 + 10));
  fs.writeFileSync(path.join(repo, "empty.js"), "");
  fs.writeFileSync(path.join(other, "unrelated.js"), "nothing\n");
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const DOC_A = new Document({
  pageContent: "const x = 1;",
  metadata: { source: "app.js", startLine: 1, endLine: 2, location: " (lines 1-2)" },
});
const DOC_GRAPH = new Document({
  pageContent: "graph doc",
  metadata: { source: "routes/followRoutes.js", files: ["routes/followRoutes.js", "app.js"], location: "" },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Fake generator: yields tokens with a delay and throws an AbortError when the signal aborts, like LangChain. */
function makeStream({ tokens = ["Hello", " world"], delayMs = 0, seen = {} } = {}) {
  return async function* ({ signal }) {
    seen.started = true;
    for (const t of tokens) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, delayMs);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
      if (signal.aborted) {
        seen.aborted = true;
        throw Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
      }
      yield t;
    }
  };
}
const defaultStream = makeStream();

const GRAPH_ROWS = [
  { kind: "function", name: "protect", file: "app.js", start_line: 1, end_line: 2 },
  { kind: "function", name: "dup", file: "app.js", start_line: 1, end_line: 1 },
  { kind: "function", name: "dup", file: "routes/followRoutes.js", start_line: 2, end_line: 3 },
  { kind: "reference", name: "protect", scope: "<module>", file: "routes/followRoutes.js", start_line: 3 },
];

/** Start the app with fake deps on 127.0.0.1:0; `over` overrides deps. */
async function withApp({ makeJobs, ...over }, fn) {
  const registry = createRegistry({ file: path.join(tmp, `reg-${Math.random().toString(36).slice(2)}.json`) });
  const calls = { listRepoFiles: 0 };
  let server;
  const deps = {
    registry,
    dataset: { repo: "social-network" },
    countRows: async (tag) =>
      tag === "ghost" ? { chunks: 0, graphRows: 0 } : { chunks: 10, graphRows: tag.endsWith("-naive") ? 0 : 5 },
    loadGraphRows: async (tag) => (tag.endsWith("-naive") || tag === "ghost" ? [] : GRAPH_ROWS),
    probeOllama: async () => ({ up: true, models: { "llama3.1:8b": true, "nomic-embed-text": false } }),
    probeSupabase: async () => ({ up: true }),
    sampleChunkSources: async () => ["app.js", "routes/followRoutes.js"],
    listRepoFiles: async () => (calls.listRepoFiles++, ["app.js", "routes/followRoutes.js"]),
    getPort: () => server.address().port,
    secrets: [FAKE_KEY, FAKE_URL],
    retrieveWithBreakdown: async () => ({
      docs: [DOC_A, DOC_GRAPH],
      sources: [
        { rank: 1, source: "app.js", retrievers: ["vector"] },
        { rank: 2, source: "routes/followRoutes.js", retrievers: ["graph"] },
      ],
    }),
    streamAnswer: defaultStream,
    createAskModel: () => ({}),
    retry: { sleep: async () => {}, delayMs: 0 },
    log: () => {},
    ...(makeJobs ? { jobs: makeJobs(registry) } : {}),
    ...over,
  };
  server = http.createServer(createApp(deps));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  try {
    return await fn({ base, registry, calls, port: server.address().port });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

const json = async (r) => ({ status: r.status, body: await r.json() });
const post = (url, body, extra = {}) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...extra });

test("health reports ollama models and supabase", async () => {
  await withApp({}, async ({ base }) => {
    const { status, body } = await json(await fetch(`${base}/health`));
    assert.equal(status, 200);
    assert.deepEqual(body, {
      ok: true,
      ollama: { up: true, models: { "llama3.1:8b": true, "nomic-embed-text": false } },
      supabase: { up: true },
    });
  });
});

test("health: a throwing probe means down, not a 500", async () => {
  await withApp(
    {
      probeSupabase: async () => {
        throw new Error("boom");
      },
    },
    async ({ base }) => {
      const { status, body } = await json(await fetch(`${base}/health`));
      assert.equal(status, 200);
      assert.equal(body.ok, false);
      assert.equal(body.supabase.up, false);
    },
  );
});

test("unknown route is 404 JSON, wrong method is 405 with Allow", async () => {
  await withApp({}, async ({ base }) => {
    const nf = await json(await fetch(`${base}/nope`));
    assert.equal(nf.status, 404);
    assert.equal(nf.body.error.code, "NOT_FOUND");
    const r = await fetch(`${base}/health`, { method: "DELETE" });
    assert.equal(r.status, 405);
    assert.equal(r.headers.get("allow"), "GET");
    assert.equal((await r.json()).error.code, "METHOD_NOT_ALLOWED");
  });
});

test("Host and Origin checks: foreign Host 403, foreign Origin 403, Vite host OK, allowed origin gets CORS", async () => {
  await withApp({}, async ({ port }) => {
    const raw = (headers) =>
      new Promise((resolve, reject) => {
        http
          .get({ host: "127.0.0.1", port, path: "/api/v1/health", headers }, (res) => {
            res.resume();
            res.on("end", () => resolve(res));
          })
          .on("error", reject);
      });
    assert.equal((await raw({ Host: "evil.com" })).statusCode, 403);
    assert.equal((await raw({ Origin: "http://evil.com" })).statusCode, 403);
    assert.equal((await raw({ Host: "localhost:5173" })).statusCode, 200);
    const ok = await raw({ Origin: "http://localhost:5173" });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers["access-control-allow-origin"], "http://localhost:5173");
    assert.equal((await raw({})).headers["access-control-allow-origin"], undefined);
  });
});

test("OPTIONS preflight answers allowed origins only", async () => {
  await withApp({}, async ({ port }) => {
    const pre = (origin) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          { host: "127.0.0.1", port, path: "/api/v1/repos", method: "OPTIONS", headers: { Origin: origin } },
          (res) => (res.resume(), resolve(res)),
        );
        req.on("error", reject);
        req.end();
      });
    const good = await pre("http://localhost:5173");
    assert.equal(good.statusCode, 204);
    assert.match(good.headers["access-control-allow-headers"], /Content-Type/);
    assert.equal((await pre("http://evil.com")).statusCode, 403);
  });
});

test("GET /repos lists entries with counts, naive twin, protected flag and warnings", async () => {
  await withApp({}, async ({ base, registry }) => {
    registry.upsert("social-network", { repoPath: repo, attached: true });
    registry.upsert("social-network-naive", { chunker: "naive", repoPath: repo });
    registry.upsert("shop", { repoPath: repo, state: "indexing", pid: 1 });
    registry.recoverOnBoot({ isAlive: () => true });
    const { body } = await json(await fetch(`${base}/repos`));
    const by = Object.fromEntries(body.repos.map((r) => [r.tag, r]));
    assert.equal(by["social-network"].chunks, 10);
    assert.equal(by["social-network"].hasNaive, true);
    assert.equal(by["social-network"].protected, true);
    assert.equal(by["social-network-naive"].graphRows, 0);
    assert.equal(by["shop"].protected, false);
    assert.deepEqual(by["shop"].warnings, ["ORPHAN_JOB"]);
  });
});

test("GET /repos/:tag: registered, unregistered, unknown, bad tag", async () => {
  await withApp({}, async ({ base, registry }) => {
    registry.upsert("shop", { repoPath: repo });
    assert.equal((await json(await fetch(`${base}/repos/shop`))).body.registered, true);
    const bare = await json(await fetch(`${base}/repos/social-network`));
    assert.deepEqual(bare.body, { tag: "social-network", registered: false, chunks: 10, graphRows: 5 });
    assert.equal((await json(await fetch(`${base}/repos/ghost`))).body.error.code, "UNKNOWN_TAG");
    assert.equal((await json(await fetch(`${base}/repos/Bad..Tag`))).body.error.code, "BAD_TAG");
  });
});

test("POST /repos attaches a root (attached, indexedAt null)", async () => {
  await withApp({}, async ({ base, registry }) => {
    const r = await json(await post(`${base}/repos`, { tag: "social-network", repoPath: repo }));
    assert.equal(r.status, 201);
    assert.equal(r.body.graphRows, 5); // live counts, not a placeholder
    const e = registry.get("social-network");
    assert.equal(e.repoPath, repo);
    assert.equal(e.attached, true);
    assert.equal(e.indexedAt, null);
    assert.equal(e.state, "ready");
  });
});

test("POST /repos guards: allow-list, root mismatch, unknown tag, overwrite needs replace", async () => {
  await withApp({ allowRoots: [path.join(tmp, "allowed-only")] }, async ({ base }) => {
    const r = await json(await post(`${base}/repos`, { tag: "shop", repoPath: repo }));
    assert.equal(r.body.error.code, "BAD_REPO_PATH");
  });
  await withApp({}, async ({ base, registry }) => {
    const mm = await json(await post(`${base}/repos`, { tag: "shop", repoPath: other }));
    assert.equal(mm.status, 400);
    assert.equal(mm.body.error.code, "ROOT_MISMATCH");
    assert.deepEqual(mm.body.error.details.missing, ["app.js", "routes/followRoutes.js"]);
    assert.equal(registry.get("shop"), null);

    assert.equal(
      (await json(await post(`${base}/repos`, { tag: "ghost", repoPath: repo }))).body.error.code,
      "UNKNOWN_TAG",
    );

    assert.equal((await post(`${base}/repos`, { tag: "shop", repoPath: repo })).status, 201);
    const again = await json(await post(`${base}/repos`, { tag: "shop", repoPath: repo }));
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "ALREADY_REGISTERED");
    const wrong = await json(await post(`${base}/repos`, { tag: "shop", repoPath: repo, replace: "other" }));
    assert.equal(wrong.body.error.code, "CONFIRM_MISMATCH");
    assert.equal((await post(`${base}/repos`, { tag: "shop", repoPath: repo, replace: "shop" })).status, 201);
  });
});

test("GET /files needs a root; second call is served from the cache", async () => {
  await withApp({}, async ({ base, registry, calls }) => {
    const none = await json(await fetch(`${base}/repos/social-network/files`));
    assert.equal(none.status, 409);
    assert.equal(none.body.error.code, "NO_REPO_ROOT");
    assert.equal((await json(await fetch(`${base}/repos/ghost/files`))).body.error.code, "UNKNOWN_TAG");

    registry.upsert("social-network", { repoPath: repo, attached: true });
    const a = await json(await fetch(`${base}/repos/social-network/files`));
    assert.deepEqual(a.body.files, ["app.js", "routes/followRoutes.js"]);
    await fetch(`${base}/repos/social-network/files`);
    assert.equal(calls.listRepoFiles, 1);
  });
});

test("repo file cache expires by TTL and when the root mtime changes", async () => {
  let t = 0;
  let mtime = 1;
  let n = 0;
  const get = createRepoFileCache({
    listRepoFiles: async () => [String(++n)],
    ttlMs: 100,
    now: () => t,
    mtimeOf: () => mtime,
  });
  assert.deepEqual(await get("/r"), ["1"]);
  assert.deepEqual(await get("/r"), ["1"]);
  t = 200;
  assert.deepEqual(await get("/r"), ["2"]);
  mtime = 2;
  assert.deepEqual(await get("/r"), ["3"]);
});

test("GET /file: range, clamp, whole file, CRLF, stale true/false/null, errors", async () => {
  await withApp({}, async ({ base, registry }) => {
    const url = (q) => `${base}/repos/shop/file?${q}`;
    registry.upsert("shop", { repoPath: repo, indexedAt: null, attached: true });

    const whole = await json(await fetch(url("path=routes/followRoutes.js")));
    assert.equal(whole.body.totalLines, 4);
    assert.equal(whole.body.lines.length, 4);
    assert.equal(whole.body.language, "javascript");
    assert.equal(whole.body.stale, null); // attached: indexedAt unknown

    const part = await json(await fetch(url("path=routes/followRoutes.js&start=2&end=3")));
    assert.deepEqual(part.body.lines, [
      { n: 2, text: "line2" },
      { n: 3, text: "line3" },
    ]);

    const clamped = await json(await fetch(url("path=routes/followRoutes.js&start=3&end=99")));
    assert.equal(clamped.body.endLine, 4);
    const past = await json(await fetch(url("path=routes/followRoutes.js&start=50&end=60")));
    assert.equal(past.body.startLine, 4);

    const crlf = await json(await fetch(url("path=app.js")));
    assert.deepEqual(
      crlf.body.lines.map((l) => l.text),
      ["const x = 1;", "export default x;"],
    );

    const empty = await json(await fetch(url("path=empty.js")));
    assert.deepEqual([empty.body.totalLines, empty.body.lines], [0, []]);

    registry.upsert("shop", { indexedAt: new Date(Date.now() + 60_000).toISOString() });
    assert.equal((await json(await fetch(url("path=app.js")))).body.stale, false);
    registry.upsert("shop", { indexedAt: new Date(Date.now() - 60_000).toISOString() });
    assert.equal((await json(await fetch(url("path=app.js")))).body.stale, true);

    assert.equal((await json(await fetch(url("path=big.js")))).body.error.code, "FILE_TOO_LARGE");
    assert.equal((await json(await fetch(url("path=../x.js")))).body.error.code, "BAD_PATH");
    assert.equal((await json(await fetch(url("path=%2e%2e%2fx.js")))).body.error.code, "BAD_PATH");
    assert.equal((await json(await fetch(url("path=missing.js")))).body.error.code, "NOT_FOUND");
    assert.equal((await json(await fetch(url("path=app.js&start=0")))).body.error.code, "BAD_REQUEST");
    assert.equal((await json(await fetch(url("")))).body.error.code, "BAD_PATH");
  });
});

test("GET /graph: symbol, file, ambiguous, W1 shape, NO_GRAPH_ROWS, unknown tag, bad query", async () => {
  await withApp({}, async ({ base }) => {
    const sym = await json(await fetch(`${base}/repos/shop/graph?symbol=protect`));
    assert.equal(sym.status, 200);
    assert.deepEqual(sym.body.definitions, [{ name: "protect", file: "app.js", startLine: 1, endLine: 2 }]);
    assert.equal(sym.body.ambiguous, false);
    assert.deepEqual(sym.body.callers, [{ file: "routes/followRoutes.js", line: 3, scope: "<module>" }]);
    assert.deepEqual(sym.body.warnings, []);

    const dup = await json(await fetch(`${base}/repos/shop/graph?symbol=dup`));
    assert.equal(dup.body.ambiguous, true);
    assert.equal(dup.body.definitions.length, 2);

    const f = await json(await fetch(`${base}/repos/shop/graph?file=app.js`));
    assert.equal(f.body.symbolsInFile.length, 2);

    const naive = await json(await fetch(`${base}/repos/shop-naive/graph?symbol=protect`));
    assert.deepEqual(naive.body.warnings, ["NO_GRAPH_ROWS"]);
    assert.deepEqual(naive.body.definitions, []);

    assert.equal((await json(await fetch(`${base}/repos/ghost/graph?symbol=x`))).body.error.code, "UNKNOWN_TAG");
    assert.equal((await json(await fetch(`${base}/repos/shop/graph`))).body.error.code, "BAD_REQUEST");
    assert.equal((await json(await fetch(`${base}/repos/shop/graph?symbol=a&file=b`))).body.error.code, "BAD_REQUEST");
  });
});

test("graph loader failure is classified as Supabase, not Ollama", async () => {
  await withApp(
    {
      loadGraphRows: async () => {
        throw new TypeError("fetch failed");
      },
    },
    async ({ base }) => {
      const r = await json(await fetch(`${base}/repos/shop/graph?symbol=x`));
      assert.equal(r.status, 503);
      assert.equal(r.body.error.code, "SUPABASE_UNAVAILABLE");
    },
  );
});

test("transient PGRST303 on a count is retried", async () => {
  let n = 0;
  await withApp(
    {
      countRows: async () => {
        if (++n < 3) throw new Error("Error searching for documents: PGRST303 JWT issued at future null");
        return { chunks: 10, graphRows: 5 };
      },
    },
    async ({ base }) => {
      const r = await json(await fetch(`${base}/repos/shop`));
      assert.equal(r.status, 200);
      assert.equal(n, 3);
    },
  );
});

test("no secret leaks: key and URL never appear in any response, including errors from throwing deps", async () => {
  const leaky = () => {
    throw new Error(`boom ${FAKE_KEY} at ${FAKE_URL}/rest/v1/code_graph`);
  };
  const leakyApi = () => {
    throw new ApiError(400, "LEAKY", `bad ${FAKE_KEY} at ${FAKE_URL}/x`);
  };
  await withApp(
    {
      countRows: async (tag) => (tag === "zzz" ? { chunks: 5, graphRows: 0 } : leaky()),
      loadGraphRows: leaky,
      sampleChunkSources: leakyApi,
      probeOllama: leaky,
      probeSupabase: leaky,
    },
    async ({ base, registry }) => {
      registry.upsert("shop", { repoPath: repo });
      const bodies = [];
      for (const [method, url, body] of [
        ["GET", "/health"],
        ["GET", "/repos"],
        ["GET", "/repos/shop"],
        ["GET", "/repos/shop/graph?symbol=x"],
        ["GET", "/repos/ghost/files"],
        ["POST", "/repos", { tag: "zzz", repoPath: repo }],
      ]) {
        const r = await fetch(base + url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        });
        bodies.push(await r.text());
      }
      assert.ok(
        bodies.some((b) => b.includes("LEAKY")),
        "the API-error path was exercised",
      );
      for (const b of bodies) {
        assert.ok(!b.includes(FAKE_KEY), b);
        assert.ok(!b.includes("fakeproject"), b);
      }
    },
  );
});

// ---- POST /ask ----

/** Read an SSE response into events as they arrive; `waitFor(name)` resolves with that event's data. */
function sseReader(response) {
  const events = [];
  const waiters = [];
  let raw = "";
  const decoder = new TextDecoder();
  const done = (async () => {
    try {
      for await (const chunk of response.body) {
        raw += decoder.decode(chunk, { stream: true });
        let i;
        while ((i = raw.indexOf("\n\n")) !== -1) {
          const block = raw.slice(0, i);
          raw = raw.slice(i + 2);
          const m = /^event: (.+)\ndata: (.*)$/s.exec(block);
          if (!m) continue;
          const ev = { event: m[1], data: JSON.parse(m[2]) };
          events.push(ev);
          waiters.filter((w) => w.name === ev.event).forEach((w) => w.resolve(ev.data));
        }
      }
    } catch {
      // aborted by the test
    }
  })();
  return {
    events,
    done,
    waitFor: (name) => {
      const hit = events.find((e) => e.event === name);
      if (hit) return Promise.resolve(hit.data);
      return new Promise((resolve) => waiters.push({ name, resolve }));
    },
  };
}

const ask = (base, body, extra = {}) =>
  post(`${base}/ask`, { tag: "shop", question: "What does protect do?", ...body }, extra);
const status = async (base) => await (await fetch(`${base}/ask/status`)).json();
async function waitIdle(base, ms = 1000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!(await status(base)).busy) return true;
    await sleep(10);
  }
  return false;
}

test("ask streams retrieval -> token* -> done; done.answer is the tokens joined", async () => {
  await withApp({}, async ({ base }) => {
    const r = await ask(base, {});
    assert.match(r.headers.get("content-type"), /text\/event-stream/);
    const sse = sseReader(r);
    await sse.done;
    assert.deepEqual(
      sse.events.map((e) => e.event),
      ["retrieval", "token", "token", "done"],
    );
    const [ret, , , done] = sse.events.map((e) => e.data);
    assert.equal(ret.tag, "shop");
    assert.equal(ret.promptVersion, "cited");
    assert.equal(ret.sources.length, 2);
    assert.deepEqual(ret.surfacedFiles, ["app.js", "routes/followRoutes.js"]);
    assert.ok(ret.askId);
    assert.equal(done.answer, "Hello world");
    assert.equal(done.citationCheck, null);
    assert.equal(done.reason, "NO_REPO_ROOT");
    assert.equal((await status(base)).busy, false);
  });
});

test("ask sends heartbeat while the model is silent", async () => {
  await withApp({ heartbeatMs: 20, streamAnswer: makeStream({ delayMs: 200, tokens: ["x"] }) }, async ({ base }) => {
    const text = await (await ask(base, {})).text();
    assert.match(text, /: ping\n\n/);
    assert.match(text, /event: done/);
  });
});

test("client abort after retrieval: generator sees the signal within 1s and the next ask is accepted", async () => {
  const seen = {};
  await withApp({ streamAnswer: makeStream({ delayMs: 5000, seen }) }, async ({ base }) => {
    const ac = new AbortController();
    const r = await ask(base, {}, { signal: ac.signal });
    const sse = sseReader(r);
    await sse.waitFor("retrieval");
    assert.equal((await status(base)).busy, true);
    ac.abort();
    const end = Date.now() + 1000;
    while (!seen.aborted && Date.now() < end) await sleep(10);
    assert.equal(seen.aborted, true);
    assert.equal(await waitIdle(base), true);
    const next = await ask(base, {}, {});
    assert.equal(next.status, 200); // not 409 BUSY
    await next.body.cancel();
  });
});

test("a non-aborted ask is NOT cancelled early (Node 22 req 'close' trap)", async () => {
  const seen = {};
  await withApp({ streamAnswer: makeStream({ tokens: ["a", "b", "c"], delayMs: 300, seen }) }, async ({ base }) => {
    const sse = sseReader(await ask(base, {}));
    await sse.done;
    assert.equal(seen.aborted, undefined);
    assert.equal(sse.events.at(-1).event, "done");
    assert.equal(sse.events.at(-1).data.answer, "abc");
  });
});

test("two POST /ask in the same tick: one stream, one 409 BUSY", async () => {
  await withApp({ streamAnswer: makeStream({ delayMs: 150 }) }, async ({ base }) => {
    const [a, b] = await Promise.all([ask(base, {}), ask(base, {})]);
    const streams = [a, b].filter((r) => r.status === 200);
    const busy = [a, b].filter((r) => r.status === 409);
    assert.equal(streams.length, 1);
    assert.equal(busy.length, 1);
    const body = await busy[0].json();
    assert.equal(body.error.code, "BUSY");
    assert.equal(body.error.details.tag, "shop");
    assert.ok(body.error.details.askId);
    await sseReader(streams[0]).done;
    assert.equal(await waitIdle(base), true);
  });
});

test("POST /ask/cancel from a second client: matching id cancels, other id does not, idle is false", async () => {
  await withApp({ streamAnswer: makeStream({ delayMs: 400, tokens: ["a", "b"] }) }, async ({ base }) => {
    const cancel = (body) => post(`${base}/ask/cancel`, body).then((r) => r.json());
    assert.deepEqual(await cancel({}), { cancelled: false }); // idle

    // Non-matching askId leaves the ask running.
    let sse = sseReader(await ask(base, {}));
    const { askId } = await sse.waitFor("retrieval");
    assert.deepEqual(await cancel({ askId: "someone-else" }), { cancelled: false });
    await sse.done;
    assert.equal(sse.events.at(-1).event, "done");

    // Matching askId cancels; the stream ends with CANCELLED and the lock is freed.
    sse = sseReader(await ask(base, {}));
    const id = (await sse.waitFor("retrieval")).askId;
    assert.deepEqual(await cancel({ askId: id }), { cancelled: true, askId: id });
    await sse.done;
    assert.equal(sse.events.at(-1).event, "error");
    assert.equal(sse.events.at(-1).data.code, "CANCELLED");
    assert.equal(await waitIdle(base), true);
    assert.ok(askId);

    // An empty body (no content-type) cancels the running ask.
    sse = sseReader(await ask(base, {}));
    await sse.waitFor("retrieval");
    const empty = await (await fetch(`${base}/ask/cancel`, { method: "POST" })).json();
    assert.equal(empty.cancelled, true);
    await sse.done;
    assert.equal(sse.events.at(-1).data.code, "CANCELLED");
  });
});

test("ask retries a transient PGRST303 during retrieval", async () => {
  let n = 0;
  await withApp(
    {
      retrieveWithBreakdown: async () => {
        if (++n < 3) throw new Error("Error searching for documents: PGRST303 JWT issued at future null");
        return { docs: [DOC_A], sources: [] };
      },
    },
    async ({ base }) => {
      const sse = sseReader(await ask(base, {}));
      await sse.done;
      assert.equal(sse.events.at(-1).event, "done");
      assert.equal(n, 3);
    },
  );
});

test("Ollama down during generation -> SSE error OLLAMA_UNAVAILABLE and the lock is freed", async () => {
  // eslint-disable-next-line require-yield -- fails before the first token, like a refused connection
  const down = async function* () {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  };
  await withApp({ streamAnswer: down }, async ({ base }) => {
    const sse = sseReader(await ask(base, {}));
    await sse.done;
    const last = sse.events.at(-1);
    assert.equal(last.event, "error");
    assert.equal(last.data.code, "OLLAMA_UNAVAILABLE");
    assert.deepEqual(Object.keys(last.data).sort(), ["code", "hint", "message"]);
    assert.equal(await waitIdle(base), true);
  });
});

test("retrieval failure after the stream opened -> SSE error, not a hung stream", async () => {
  await withApp(
    {
      retrieveWithBreakdown: async () => {
        throw new TypeError("fetch failed");
      },
    },
    async ({ base }) => {
      const sse = sseReader(await ask(base, {}));
      await sse.done;
      assert.equal(sse.events.at(-1).data.code, "OLLAMA_UNAVAILABLE");
    },
  );
});

test("UNKNOWN_TAG is plain JSON 404 before any stream, and the lock is free afterwards", async () => {
  await withApp({}, async ({ base }) => {
    const r = await ask(base, { tag: "ghost" });
    assert.equal(r.status, 404);
    assert.match(r.headers.get("content-type"), /application\/json/);
    assert.equal((await r.json()).error.code, "UNKNOWN_TAG");
    assert.equal((await status(base)).busy, false);
  });
});

test("ask validation: bad tag, empty and long question, bad promptVersion", async () => {
  await withApp({}, async ({ base }) => {
    const code = async (body) => (await (await ask(base, body)).json()).error.code;
    assert.equal(await code({ tag: "Bad Tag" }), "BAD_TAG");
    assert.equal(await code({ question: "  " }), "BAD_REQUEST");
    assert.equal(await code({ question: "x".repeat(2001) }), "BAD_REQUEST");
    assert.equal(await code({ promptVersion: "nope" }), "BAD_REQUEST");
    assert.equal((await status(base)).busy, false);
  });
});

test("warnings: NO_GRAPH_ROWS on a naive tag, PARTIAL_INDEX on a partial tag", async () => {
  await withApp({}, async ({ base, registry }) => {
    registry.upsert("shop", { state: "partial", repoPath: null });
    let sse = sseReader(await ask(base, { tag: "shop-naive" }));
    await sse.done;
    assert.deepEqual(sse.events[0].data.warnings, ["NO_GRAPH_ROWS"]);
    sse = sseReader(await ask(base, {}));
    await sse.done;
    assert.deepEqual(sse.events[0].data.warnings, ["PARTIAL_INDEX"]);
  });
});

test("ask on a tag being indexed -> 409 TAG_INDEXING; orphaned index -> 409 ORPHAN_JOB", async () => {
  await withApp({ jobs: { isTagReserved: (t) => t === "shop" } }, async ({ base }) => {
    const r = await ask(base, {});
    assert.equal(r.status, 409);
    assert.equal((await r.json()).error.code, "TAG_INDEXING");
    assert.equal((await status(base)).busy, false);
  });
  await withApp({}, async ({ base, registry }) => {
    registry.upsert("shop", { state: "indexing", pid: 7 });
    registry.recoverOnBoot({ isAlive: () => true });
    const r = await ask(base, {});
    assert.equal(r.status, 409);
    const body = await r.json();
    assert.equal(body.error.code, "ORPHAN_JOB");
    assert.equal(body.error.details.pid, 7);
  });
});

test("done.citationCheck marks a correctly cited repo-relative file as grounded", async () => {
  await withApp({ streamAnswer: makeStream({ tokens: ["See app.js (lines 1-2)."] }) }, async ({ base, registry }) => {
    registry.upsert("shop", { repoPath: repo, attached: true });
    const sse = sseReader(await ask(base, {}));
    await sse.done;
    const { citationCheck } = sse.events.at(-1).data;
    assert.equal(citationCheck.files.length, 1);
    assert.equal(citationCheck.files[0].resolved, "app.js");
    assert.equal(citationCheck.files[0].grounded, true);
    assert.deepEqual(citationCheck.nonexistentFiles, []);
    assert.equal(citationCheck.invalidLineCites.length, 0);
  });
});

// ---- index jobs ----

function fakeChild() {
  const child = new EventEmitter();
  child.pid = 31337;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.signals = [];
  child.kill = (sig) => child.signals.push(sig);
  return child;
}

/** Options for withApp that wire a real job manager to a fake spawn; `spawned` collects the children. */
function jobOpts(spawned = []) {
  return {
    makeJobs: (registry) =>
      createJobManager({
        registry,
        cliPath: "/cortex/src/cli.js",
        cwd: "/cortex",
        secrets: [FAKE_KEY, FAKE_URL],
        spawn: (cmd, args) => {
          const child = fakeChild();
          spawned.push({ cmd, args, child });
          return child;
        },
      }),
    // a brand-new tag has no rows; "social-network" and "shop" do
    countRows: async (tag) => (tag.startsWith("new") ? { chunks: 0, graphRows: 0 } : { chunks: 10, graphRows: 5 }),
  };
}
const startJob = (base, body) => post(`${base}/index-jobs`, { repoPath: repo, name: "newrepo", ...body });

test("POST /index-jobs returns 202 at once and spawns the CLI for the derived tag", async () => {
  const spawned = [];
  await withApp(jobOpts(spawned), async ({ base, registry }) => {
    const r = await json(await startJob(base, {}));
    assert.equal(r.status, 202);
    assert.equal(r.body.job.tag, "newrepo");
    assert.equal(r.body.job.status, "running");
    assert.deepEqual(spawned[0].args, ["/cortex/src/cli.js", "index", repo, "newrepo", "--chunker", "ast"]);
    assert.equal(registry.get("newrepo").state, "indexing");

    spawned[0].child.emit("close", 0);
    const list = await json(await fetch(`${base}/index-jobs`));
    assert.equal(list.body.jobs[0].status, "succeeded");
    assert.equal((await json(await fetch(`${base}/index-jobs/${r.body.job.id}`))).body.job.status, "succeeded");
    assert.equal((await json(await fetch(`${base}/index-jobs/nope`))).body.error.code, "NOT_FOUND");

    const naive = await json(await startJob(base, { chunker: "naive" }));
    assert.equal(naive.body.job.tag, "newrepo-naive");
  });
});

test("POST /index-jobs guards: name, chunker, protected eval tags, confirm mismatch, repo path", async () => {
  const spawned = [];
  await withApp(jobOpts(spawned), async ({ base }) => {
    const code = async (body) => (await json(await startJob(base, body))).body.error.code;
    assert.equal(await code({ name: "x-naive" }), "BAD_NAME");
    assert.equal(await code({ name: "Bad Name" }), "BAD_NAME");
    assert.equal(await code({ chunker: "other" }), "BAD_REQUEST");
    assert.equal(await code({ name: "social-network" }), "PROTECTED_TAG");
    assert.equal(
      await code({ name: "social-network", chunker: "naive", replace: "social-network-naive" }),
      "PROTECTED_TAG",
    );
    assert.equal(await code({ replace: "something-else" }), "CONFIRM_MISMATCH");
    assert.equal(await code({ repoPath: "relative/path" }), "BAD_REPO_PATH");
    assert.equal(await code({ repoPath: path.join(tmp, "missing") }), "BAD_REPO_PATH");
    assert.equal(spawned.length, 0);
    // a failed validation after reservation must not leave the manager reserved
    assert.equal((await startJob(base, {})).status, 202);
  });
});

test("POST /index-jobs: allow-list is enforced", async () => {
  await withApp({ ...jobOpts(), allowRoots: [path.join(tmp, "allowed-only")] }, async ({ base }) => {
    assert.equal((await json(await startJob(base, {}))).body.error.code, "BAD_REPO_PATH");
  });
});

test("existing tag needs replace === tag (TAG_EXISTS with counts); no job starts without it", async () => {
  const spawned = [];
  await withApp(jobOpts(spawned), async ({ base }) => {
    const r = await json(await startJob(base, { name: "shop" }));
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "TAG_EXISTS");
    assert.deepEqual(r.body.error.details, { tag: "shop", chunks: 10, graphRows: 5 });
    assert.equal(spawned.length, 0);
    assert.equal((await startJob(base, { name: "shop", replace: "shop" })).status, 202);
    assert.equal(spawned.length, 1);
  });
});

test("a registered tag with no rows still counts as existing", async () => {
  await withApp(jobOpts(), async ({ base, registry }) => {
    registry.upsert("newrepo", { repoPath: repo });
    assert.equal((await json(await startJob(base, {}))).body.error.code, "TAG_EXISTS");
  });
});

test("second job while one runs -> 409 JOB_RUNNING", async () => {
  await withApp(jobOpts(), async ({ base }) => {
    assert.equal((await startJob(base, {})).status, 202);
    const r = await json(await startJob(base, { name: "newother" }));
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "JOB_RUNNING");
  });
});

test("ask on a tag being indexed -> 409 TAG_INDEXING; an ask on another tag still works", async () => {
  await withApp(jobOpts(), async ({ base }) => {
    assert.equal((await startJob(base, {})).status, 202);
    const r = await json(await ask(base, { tag: "newrepo" }));
    assert.equal(r.body.error.code, "TAG_INDEXING");
    const other = await ask(base, { tag: "shop" });
    assert.equal(other.status, 200);
    await sseReader(other).done;
  });
});

test("index job on a tag with a running ask -> 409 TAG_IN_USE", async () => {
  await withApp({ ...jobOpts(), streamAnswer: makeStream({ delayMs: 300 }) }, async ({ base }) => {
    const sse = sseReader(await ask(base, { tag: "shop" }));
    await sse.waitFor("retrieval");
    const r = await json(await startJob(base, { name: "shop", replace: "shop" }));
    assert.equal(r.body.error.code, "TAG_IN_USE");
    await sse.done;
  });
});

test("job and ask on the same tag in the same tick: exactly one is accepted", async () => {
  const spawned = [];
  await withApp(
    {
      ...jobOpts(spawned),
      // resolves after a tick so both handlers are in flight together
      countRows: async () => {
        await sleep(5);
        return { chunks: 10, graphRows: 5 };
      },
    },
    async ({ base }) => {
      const [j, a] = await Promise.all([startJob(base, { name: "shop", replace: "shop" }), ask(base, { tag: "shop" })]);
      const jobOk = j.status === 202;
      const askOk = a.status === 200;
      assert.equal(jobOk !== askOk, true, `job ${j.status}, ask ${a.status}`);
      if (jobOk) assert.equal((await a.json()).error.code, "TAG_INDEXING");
      else assert.equal((await j.json()).error.code, "TAG_IN_USE");
      if (askOk) await sseReader(a).done;
    },
  );
});

test("a reservation whose TAG_EXISTS check fails is released (a following ask is accepted)", async () => {
  await withApp(jobOpts(), async ({ base }) => {
    assert.equal((await startJob(base, { name: "shop" })).status, 409); // TAG_EXISTS
    const a = await ask(base, { tag: "shop" });
    assert.equal(a.status, 200);
    await sseReader(a).done;
  });
});

test("GET /index-jobs/:id/events replays state, streams progress and ends; a late subscriber sees the end", async () => {
  const spawned = [];
  await withApp(jobOpts(spawned), async ({ base }) => {
    const { body } = await json(await startJob(base, {}));
    const id = body.job.id;
    const sse = sseReader(await fetch(`${base}/index-jobs/${id}/events`));
    const first = await sse.waitFor("progress");
    assert.equal(first.status, "running"); // replayed current state
    const { child } = spawned[0];
    child.stdout.write("Found 3 files in /x\n");
    await sleep(30);
    child.emit("close", 0);
    await sse.done;
    const types = sse.events.map((e) => e.event);
    assert.ok(types.includes("log"));
    assert.equal(types.at(-1), "end");
    assert.ok(sse.events.some((e) => e.event === "progress" && e.data.stage === "scanning"));
    assert.equal(sse.events.at(-1).data.status, "succeeded");

    const late = sseReader(await fetch(`${base}/index-jobs/${id}/events`));
    await late.done;
    assert.deepEqual(
      late.events.map((e) => e.event),
      ["progress", "end"],
    );
    assert.equal((await json(await fetch(`${base}/index-jobs/missing/events`))).body.error.code, "NOT_FOUND");
  });
});

test("DELETE /index-jobs/:id cancels with a PARTIAL_TAG warning; a finished job is 409", async () => {
  const spawned = [];
  await withApp(jobOpts(spawned), async ({ base, registry }) => {
    const { body } = await json(await startJob(base, {}));
    const r = await json(await fetch(`${base}/index-jobs/${body.job.id}`, { method: "DELETE" }));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.warnings, ["PARTIAL_TAG"]);
    assert.equal(r.body.job.status, "cancelled");
    assert.deepEqual(spawned[0].child.signals, ["SIGTERM"]);
    assert.equal(registry.get("newrepo").state, "partial");
    spawned[0].child.emit("close", null);
    const again = await json(await fetch(`${base}/index-jobs/${body.job.id}`, { method: "DELETE" }));
    assert.equal(again.body.error.code, "JOB_NOT_RUNNING");
  });
});

test("no secret leaks from job responses and events (key and URL on the child's output)", async () => {
  const spawned = [];
  await withApp(jobOpts(spawned), async ({ base }) => {
    const { body } = await json(await startJob(base, {}));
    const id = body.job.id;
    const sse = sseReader(await fetch(`${base}/index-jobs/${id}/events`));
    await sse.waitFor("progress");
    const { child } = spawned[0];
    child.stdout.write(`using ${FAKE_URL} and ${FAKE_KEY}\n`);
    child.stderr.write(`Error: ${FAKE_URL}/rest/v1 rejected ${FAKE_KEY}\n`);
    await sleep(30);
    child.emit("close", 1);
    await sse.done;
    const text = JSON.stringify([
      sse.events,
      await (await fetch(`${base}/index-jobs/${id}`)).text(),
      await (await fetch(`${base}/index-jobs`)).text(),
    ]);
    assert.ok(!text.includes(FAKE_KEY), "key leaked");
    assert.ok(!text.includes("fakeproject"), "url leaked");
    assert.ok(text.includes("rejected"), "stderr tail kept (scrubbed)");
  });
});

test("without a job manager the index-job routes answer 501", async () => {
  await withApp({}, async ({ base }) => {
    assert.equal((await startJob(base, {})).status, 501);
  });
});

// ---- eval routes ----

test("eval routes serve runs, dataset, answers and review, and 501 without evalData", async () => {
  const calls = [];
  const evalData = {
    listRuns: () => (calls.push("runs"), [{ id: "eval-x" }]),
    getRun: (id) => {
      if (id !== "eval-x") throw new ApiError(404, "NOT_FOUND", "No such item.");
      return { meta: { id }, summary: {}, perQuestion: {} };
    },
    getDataset: () => ({ status: "reviewed", repo: "r", questions: [] }),
    listAnswerSets: () => [{ id: "answers-cited" }],
    getAnswerSet: async (id) => ({ meta: { id }, answers: [] }),
    getReview: () => ({ text: "# r" }),
  };
  await withApp({ evalData }, async ({ base }) => {
    assert.deepEqual((await json(await fetch(`${base}/eval/runs`))).body, { runs: [{ id: "eval-x" }] });
    assert.equal((await json(await fetch(`${base}/eval/runs/eval-x`))).body.meta.id, "eval-x");
    const miss = await json(await fetch(`${base}/eval/runs/nope`));
    assert.equal(miss.status, 404);
    assert.equal(miss.body.error.code, "NOT_FOUND");
    assert.equal((await json(await fetch(`${base}/eval/dataset`))).body.repo, "r");
    assert.equal((await json(await fetch(`${base}/eval/answers`))).body.answerSets[0].id, "answers-cited");
    assert.equal((await json(await fetch(`${base}/eval/answers/answers-cited`))).body.meta.id, "answers-cited");
    assert.equal((await json(await fetch(`${base}/eval/review`))).body.text, "# r");
    // read-only: no write verbs exist
    assert.equal((await fetch(`${base}/eval/runs`, { method: "POST" })).status, 405);
  });
  await withApp({}, async ({ base }) => {
    assert.equal((await fetch(`${base}/eval/runs`)).status, 501);
  });
});
