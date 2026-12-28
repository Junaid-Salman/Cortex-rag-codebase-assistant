// @vitest-environment node
import { test, afterEach, vi } from "vitest";
import assert from "node:assert/strict";
import { ApiError, requestJson, apiErrorFromEnvelope, isAbortError } from "./client.js";

afterEach(() => vi.unstubAllGlobals());

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

test("GET never sets Content-Type and prefixes /api/v1", async () => {
  const fetchMock = vi.fn(async () => json({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  assert.deepEqual(await requestJson("/health"), { ok: true });
  const [url, init] = fetchMock.mock.calls[0];
  assert.equal(url, "/api/v1/health");
  assert.equal(init.method, "GET");
  assert.equal(init.headers["Content-Type"], undefined);
  assert.equal(init.body, undefined);
});

test("a body sets the JSON content type, including the empty cancel body", async () => {
  const fetchMock = vi.fn(async () => json({ cancelled: false }));
  vi.stubGlobal("fetch", fetchMock);
  await requestJson("/ask/cancel", { method: "POST", body: {} });
  const [, init] = fetchMock.mock.calls[0];
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.equal(init.body, "{}");
});

test("409 with an envelope becomes an ApiError with code, hint and details", async () => {
  const envelope = {
    error: {
      code: "BUSY",
      message: "Another question is being answered.",
      hint: "Wait or cancel it.",
      details: { tag: "t", askId: "a1", startedAt: "2026-12-25T00:00:00.000Z" },
    },
  };
  vi.stubGlobal("fetch", async () => json(envelope, 409));
  await assert.rejects(requestJson("/ask/status"), (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 409);
    assert.equal(err.code, "BUSY");
    assert.equal(err.message, "Another question is being answered.");
    assert.equal(err.hint, "Wait or cancel it.");
    assert.equal(err.details.askId, "a1");
    return true;
  });
});

test("an envelope without hint or details gives hint null and details null", () => {
  const err = apiErrorFromEnvelope(200, { code: "CANCELLED", message: "The answer was cancelled.", hint: null });
  assert.equal(err.hint, null);
  assert.equal(err.details, null);
  assert.equal(apiErrorFromEnvelope(200, { message: "no code" }), null);
  assert.equal(apiErrorFromEnvelope(200, null), null);
});

test("an HTML 502 from the proxy is API_UNREACHABLE", async () => {
  vi.stubGlobal("fetch", async () => new Response("<html>Bad Gateway</html>", { status: 502 }));
  await assert.rejects(requestJson("/health"), { code: "API_UNREACHABLE", status: 502 });
});

test("an empty 504 is API_UNREACHABLE; an empty 500 is BAD_RESPONSE", async () => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 504 }));
  await assert.rejects(requestJson("/health"), { code: "API_UNREACHABLE" });
  vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
  await assert.rejects(requestJson("/health"), { code: "BAD_RESPONSE", status: 500 });
});

test("a 503 that carries the API envelope keeps its own code", async () => {
  vi.stubGlobal("fetch", async () =>
    json({ error: { code: "OLLAMA_UNAVAILABLE", message: "Ollama is down.", hint: "ollama serve" } }, 503),
  );
  await assert.rejects(requestJson("/health"), { code: "OLLAMA_UNAVAILABLE", status: 503 });
});

test("a 200 that is not JSON is BAD_RESPONSE", async () => {
  vi.stubGlobal("fetch", async () => new Response("<html></html>", { status: 200 }));
  await assert.rejects(requestJson("/health"), { code: "BAD_RESPONSE", status: 200 });
});

test("a rejected fetch is API_UNREACHABLE with status 0", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(requestJson("/health"), { code: "API_UNREACHABLE", status: 0 });
});

test("an abort passes through untouched", async () => {
  vi.stubGlobal("fetch", async (_url, init) => {
    init.signal.throwIfAborted();
    return json({});
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(requestJson("/health", { signal: controller.signal }), (err) => {
    assert.ok(isAbortError(err));
    assert.ok(!(err instanceof ApiError));
    return true;
  });
});
