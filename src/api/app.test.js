import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createApp, createRepoFileCache } from "./app.js";
import { createRegistry } from "./registry.js";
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

const GRAPH_ROWS = [
  { kind: "function", name: "protect", file: "app.js", start_line: 1, end_line: 2 },
  { kind: "function", name: "dup", file: "app.js", start_line: 1, end_line: 1 },
  { kind: "function", name: "dup", file: "routes/followRoutes.js", start_line: 2, end_line: 3 },
  { kind: "reference", name: "protect", scope: "<module>", file: "routes/followRoutes.js", start_line: 3 },
];

/** Start the app with fake deps on 127.0.0.1:0; `over` overrides deps. */
async function withApp(over, fn) {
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
    retry: { sleep: async () => {}, delayMs: 0 },
    log: () => {},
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
