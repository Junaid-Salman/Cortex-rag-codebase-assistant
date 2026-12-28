// @vitest-environment node
import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { readSse, withWatchdog, postSse, getSse } from "./sse.js";

const enc = new TextEncoder();

/** A Response whose body yields exactly these byte chunks. */
function streamOf(chunks, init = { status: 200 }) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const c of chunks) controller.enqueue(c);
        controller.close();
      },
    }),
    init,
  );
}

async function collect(response, extra = {}) {
  const events = [];
  let activity = 0;
  await readSse(response, { onEvent: (e, d) => events.push([e, d]), onActivity: () => activity++, ...extra });
  return { events, activity };
}

// Every event type in docs/api.md (ask + job streams), including a multi-byte character in a token.
const WIRE =
  `event: retrieval\ndata: ${JSON.stringify({ askId: "a1", tag: "t", sources: [{ rank: 1, source: "a.js" }], warnings: [] })}\n\n` +
  `: ping\n\n` +
  `event: token\ndata: ${JSON.stringify({ text: "héllo 😀 wörld" })}\n\n` +
  `event: done\ndata: ${JSON.stringify({ answer: "ok", seconds: 3, citationCheck: null, reason: "NO_REPO_ROOT" })}\n\n` +
  `event: error\ndata: ${JSON.stringify({ code: "CANCELLED", message: "The answer was cancelled.", hint: null })}\n\n` +
  `event: progress\ndata: ${JSON.stringify({ id: "j1", status: "running" })}\n\n` +
  `event: log\ndata: ${JSON.stringify({ stream: "stdout", line: "scanning" })}\n\n` +
  `event: end\ndata: ${JSON.stringify({ id: "j1", status: "succeeded" })}\n\n`;

const EXPECTED = [
  ["retrieval", { askId: "a1", tag: "t", sources: [{ rank: 1, source: "a.js" }], warnings: [] }],
  ["token", { text: "héllo 😀 wörld" }],
  ["done", { answer: "ok", seconds: 3, citationCheck: null, reason: "NO_REPO_ROOT" }],
  ["error", { code: "CANCELLED", message: "The answer was cancelled.", hint: null }],
  ["progress", { id: "j1", status: "running" }],
  ["log", { stream: "stdout", line: "scanning" }],
  ["end", { id: "j1", status: "succeeded" }],
];

test("parses every documented event type from one chunk", async () => {
  const { events } = await collect(streamOf([enc.encode(WIRE)]));
  assert.deepEqual(events, EXPECTED);
});

test("the same bytes split at every offset (including inside a UTF-8 character) give identical events", async () => {
  const bytes = enc.encode(WIRE);
  for (let cut = 1; cut < bytes.length; cut++) {
    const { events } = await collect(streamOf([bytes.slice(0, cut), bytes.slice(cut)]));
    assert.deepEqual(events, EXPECTED, `split at byte ${cut}`);
  }
});

test("one byte per chunk gives identical events", async () => {
  const bytes = enc.encode(WIRE);
  const { events } = await collect(streamOf(Array.from(bytes, (b) => Uint8Array.of(b))));
  assert.deepEqual(events, EXPECTED);
});

test("comment-only streams emit no events but report activity", async () => {
  const { events, activity } = await collect(streamOf([enc.encode(": ping\n\n"), enc.encode(": ping\n\n")]));
  assert.deepEqual(events, []);
  assert.equal(activity, 2);
});

test("CRLF and bare CR framing, split between the CR and the LF", async () => {
  const crlf = 'event: token\r\ndata: {"text":"a"}\r\n\r\nevent: token\rdata: {"text":"b"}\r\r';
  const bytes = enc.encode(crlf);
  for (let cut = 1; cut < bytes.length; cut++) {
    const { events } = await collect(streamOf([bytes.slice(0, cut), bytes.slice(cut)]));
    assert.deepEqual(events, [
      ["token", { text: "a" }],
      ["token", { text: "b" }],
    ]);
  }
});

test("multi-line data is joined with a newline; one leading space is stripped; unknown fields are ignored", async () => {
  const wire = 'id: 7\nretry: 100\nevent: x\ndata: {"a":\ndata:  1}\n\n';
  const { events } = await collect(streamOf([enc.encode(wire)]));
  assert.deepEqual(events, [["x", { a: 1 }]]);
});

test("an event with no event field is a 'message'; a block with no data dispatches nothing", async () => {
  const { events } = await collect(streamOf([enc.encode('event: lonely\n\ndata: {"n":1}\n\n')]));
  assert.deepEqual(events, [["message", { n: 1 }]]);
});

test("a stream that ends mid-event drops the partial event", async () => {
  const { events } = await collect(
    streamOf([enc.encode('event: token\ndata: {"text":"a"}\n\nevent: token\ndata: {"te')]),
  );
  assert.deepEqual(events, [["token", { text: "a" }]]);
  const noBlank = await collect(streamOf([enc.encode('event: token\ndata: {"text":"a"}\n')]));
  assert.deepEqual(noBlank.events, []);
});

test("a stream that ends on a dangling partial character still delivers the complete events before it", async () => {
  const complete = enc.encode('event: token\ndata: {"text":"😀"}\n\n');
  const smiley = enc.encode("😀");
  // Complete event, then only the first two bytes of a four-byte character, then the stream ends.
  const { events } = await collect(streamOf([complete.slice(0, 30), complete.slice(30), smiley.slice(0, 2)]));
  assert.deepEqual(events, [["token", { text: "😀" }]]);
});

test("malformed data reports parse-error and the stream continues", async () => {
  const { events } = await collect(
    streamOf([enc.encode('event: token\ndata: {oops\n\nevent: token\ndata: {"text":"b"}\n\n')]),
  );
  assert.deepEqual(events, [
    ["parse-error", { event: "token", raw: "{oops" }],
    ["token", { text: "b" }],
  ]);
});

test("aborting the signal stops reading with an AbortError", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode('event: token\ndata: {"text":"a"}\n\n'));
      // never closes: the connection stays open like a long answer
    },
    cancel() {
      cancelled = true;
    },
  });
  const controller = new AbortController();
  const events = [];
  const pending = readSse(new Response(body), {
    signal: controller.signal,
    onEvent: (e, d) => {
      events.push([e, d]);
      controller.abort();
    },
  });
  await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(events, [["token", { text: "a" }]]);
  assert.equal(cancelled, true);
});

test("an already-aborted signal rejects without emitting events", async () => {
  const controller = new AbortController();
  controller.abort();
  const events = [];
  await assert.rejects(
    readSse(streamOf([enc.encode('event: token\ndata: {"text":"a"}\n\n')]), {
      signal: controller.signal,
      onEvent: (e) => events.push(e),
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(events, []);
});

// --- postSse / getSse -------------------------------------------------------------------------------------------

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("postSse sends a JSON POST and streams events", async () => {
  const fetchMock = vi.fn(async () => streamOf([enc.encode('event: token\ndata: {"text":"hi"}\n\n')]));
  vi.stubGlobal("fetch", fetchMock);
  const events = [];
  await postSse("/ask", { tag: "t", question: "q" }, { onEvent: (e, d) => events.push([e, d]) });
  const [url, init] = fetchMock.mock.calls[0];
  assert.equal(url, "/api/v1/ask");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.equal(init.body, '{"tag":"t","question":"q"}');
  assert.deepEqual(events, [["token", { text: "hi" }]]);
});

test("postSse throws the 409 BUSY envelope before any event", async () => {
  const envelope = {
    error: { code: "BUSY", message: "Another question is being answered.", hint: "Wait.", details: { askId: "a9" } },
  };
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(envelope), { status: 409 }));
  const events = [];
  await assert.rejects(postSse("/ask", {}, { onEvent: (e) => events.push(e) }), (err) => {
    assert.equal(err.name, "ApiError");
    assert.equal(err.status, 409);
    assert.equal(err.code, "BUSY");
    assert.deepEqual(err.details, { askId: "a9" });
    return true;
  });
  assert.deepEqual(events, []);
});

test("getSse sends no body and no Content-Type", async () => {
  const fetchMock = vi.fn(async () => streamOf([]));
  vi.stubGlobal("fetch", fetchMock);
  await getSse("/index-jobs/j1/events", { onEvent() {} });
  const [, init] = fetchMock.mock.calls[0];
  assert.equal(init.method, "GET");
  assert.equal(init.body, undefined);
  assert.equal(init.headers["Content-Type"], undefined);
});

// --- watchdog ---------------------------------------------------------------------------------------------------

test("withWatchdog fires after ms of silence and touch() resets it", () => {
  vi.useFakeTimers();
  let fired = 0;
  const dog = withWatchdog(60000, () => fired++);
  vi.advanceTimersByTime(59000);
  dog.touch();
  vi.advanceTimersByTime(59000);
  assert.equal(fired, 0);
  vi.advanceTimersByTime(2000);
  assert.equal(fired, 1);
  dog.touch();
  vi.advanceTimersByTime(120000);
  assert.equal(fired, 1, "fires once");
});

test("withWatchdog.stop() prevents the timeout", () => {
  vi.useFakeTimers();
  let fired = 0;
  const dog = withWatchdog(1000, () => fired++);
  dog.stop();
  vi.advanceTimersByTime(5000);
  assert.equal(fired, 0);
});

/** A Response whose reader we can observe: `cancelled()` says whether the stream was cancelled. */
function observed(chunks, { failAfter = false } = {}) {
  let cancelled = false;
  let i = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (i < chunks.length) controller.enqueue(chunks[i++]);
      else if (failAfter) controller.error(new TypeError("terminated"));
      else controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  return { response: new Response(body), cancelled: () => cancelled };
}

test("H1: a handler that throws cancels the reader, so the server stops generating", async () => {
  const { response, cancelled } = observed([
    enc.encode('event: token\ndata: {"text":"a"}\n\n'),
    enc.encode(": ping\n\n"),
  ]);
  await assert.rejects(
    readSse(response, {
      onEvent: () => {
        throw new Error("handler bug");
      },
    }),
    /handler bug/,
  );
  assert.equal(cancelled(), true);
});

test("H1: a network error mid-stream is API_UNREACHABLE after the events already delivered", async () => {
  const { response, cancelled } = observed([enc.encode('event: token\ndata: {"text":"a"}\n\n')], { failAfter: true });
  const events = [];
  await assert.rejects(readSse(response, { onEvent: (e, d) => events.push([e, d]) }), { code: "API_UNREACHABLE" });
  assert.deepEqual(events, [["token", { text: "a" }]]);
  void cancelled; // an errored stream has nothing left to cancel
});

test("a stream the server ends normally is not cancelled", async () => {
  const { response, cancelled } = observed([enc.encode('event: done\ndata: {"answer":"x"}\n\n')]);
  await readSse(response, { onEvent() {} });
  assert.equal(cancelled(), false);
});
