import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { ApiError, openSse, readJson, sendError, sendJson, toErrorBody } from "./http.js";

/** Start a server on 127.0.0.1:0, run `fn(baseUrl)`, close it. */
async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`, server);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

const quiet = { log: () => {} };

// One per status class: the body is exactly { error: { code, message, hint, details? } }.
const CASES = [
  [400, new ApiError(400, "BAD_REQUEST", "bad")],
  [403, new ApiError(403, "FORBIDDEN_HOST", "no")],
  [404, new ApiError(404, "NOT_FOUND", "gone")],
  [409, new ApiError(409, "BUSY", "busy", { details: { tag: "x" } })],
  [413, new ApiError(413, "BODY_TOO_LARGE", "big")],
  [500, new Error("kaboom")],
  [503, Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } })],
];

for (const [status, err] of CASES) {
  test(`error envelope for status ${status}`, async () => {
    await withServer(
      (req, res) => sendError(res, err, { phase: "generate", ...quiet }),
      async (base) => {
        const r = await fetch(base);
        assert.equal(r.status, status);
        const body = await r.json();
        assert.deepEqual(Object.keys(body), ["error"]);
        const keys = Object.keys(body.error);
        for (const k of ["code", "message", "hint"]) assert.ok(keys.includes(k), k);
        assert.ok(
          keys.every((k) => ["code", "message", "hint", "details"].includes(k)),
          keys.join(),
        );
        assert.equal(typeof body.error.code, "string");
      },
    );
  });
}

test("toErrorBody gives the same inner object an SSE error event carries", () => {
  const err = new ApiError(409, "BUSY", "busy", { hint: "wait", details: { tag: "x" } });
  const { status, body } = toErrorBody(err);
  assert.equal(status, 409);
  assert.deepEqual(body, { code: "BUSY", message: "busy", hint: "wait", details: { tag: "x" } });
});

test("readJson: valid, empty (allowEmpty), bad JSON, too large, wrong content type", async () => {
  await withServer(
    async (req, res) => {
      try {
        const body = await readJson(req, { limit: 64, allowEmpty: req.url === "/empty" });
        sendJson(res, 200, { body });
      } catch (err) {
        sendError(res, err, quiet);
      }
    },
    async (base) => {
      const post = (url, body, type = "application/json") =>
        fetch(base + url, { method: "POST", body, headers: type ? { "Content-Type": type } : {} });
      assert.deepEqual((await (await post("/", '{"a":1}')).json()).body, { a: 1 });
      assert.deepEqual((await (await post("/empty", "", null)).json()).body, {});
      const empty = await post("/", "", null);
      assert.equal(empty.status, 400);
      const bad = await post("/", "{nope");
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).error.code, "BAD_JSON");
      const big = await post("/", JSON.stringify({ x: "y".repeat(200) }));
      assert.equal(big.status, 413);
      assert.equal((await big.json()).error.code, "BODY_TOO_LARGE");
      const wrong = await post("/", '{"a":1}', "text/plain");
      assert.equal(wrong.status, 415);
    },
  );
});

test("openSse sends events and a heartbeat comment", async () => {
  await withServer(
    (req, res) => {
      const sse = openSse(res, { heartbeatMs: 20 });
      sse.send("hello", { n: 1 });
      setTimeout(() => sse.close(), 120);
    },
    async (base) => {
      const r = await fetch(base);
      assert.match(r.headers.get("content-type"), /text\/event-stream/);
      assert.equal(r.headers.get("x-accel-buffering"), "no");
      const text = await r.text();
      assert.match(text, /event: hello\ndata: {"n":1}\n\n/);
      assert.match(text, /: ping\n\n/);
    },
  );
});

/** Raw POST over a socket so the test controls when the client goes away. */
function rawPost(port, path) {
  return http.request({
    host: "127.0.0.1",
    port,
    path,
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
}

test("onDisconnect does NOT fire after a POST body is read on a still-open connection", async () => {
  let fired = false;
  let bodyRead;
  const done = new Promise((r) => (bodyRead = r));
  await withServer(
    async (req, res) => {
      await readJson(req);
      const sse = openSse(res, { heartbeatMs: 10000 });
      sse.onDisconnect(() => (fired = true));
      sse.send("retrieval", {});
      bodyRead();
      // keep the stream open for a while with the body already consumed
      setTimeout(() => sse.close(), 300);
    },
    async (base, server) => {
      const req = rawPost(server.address().port, "/");
      const gotResponse = new Promise((r) => req.on("response", (res) => (res.resume(), res.on("end", r))));
      req.end('{"a":1}');
      await done;
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(fired, false);
      await gotResponse;
      assert.equal(fired, false);
    },
  );
});

test("onDisconnect fires when the client destroys the socket", async () => {
  let fired;
  const firedP = new Promise((r) => (fired = r));
  await withServer(
    (req, res) => {
      const sse = openSse(res, { heartbeatMs: 10000 });
      sse.onDisconnect(() => fired(true));
      sse.send("retrieval", {});
    },
    async (base, server) => {
      const req = rawPost(server.address().port, "/");
      req.on("error", () => {});
      req.on("response", (res) => {
        res.once("data", () => req.destroy());
      });
      req.end("{}");
      const result = await Promise.race([firedP, new Promise((r) => setTimeout(() => r("timeout"), 1500))]);
      assert.equal(result, true);
    },
  );
});

test("onDisconnect does not fire after res.end()", async () => {
  let fired = false;
  await withServer(
    (req, res) => {
      const sse = openSse(res, { heartbeatMs: 10000 });
      sse.onDisconnect(() => (fired = true));
      sse.send("done", {});
      sse.close();
    },
    async (base) => {
      await (await fetch(base)).text();
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(fired, false);
    },
  );
});
