import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, classifyError, isTransientSupabaseError, scrubSecrets } from "./errors.js";

const quiet = { log: () => {} };

// Message formats copied from the real throw sites:
//  - @langchain/community SupabaseVectorStore: `Error searching for documents: ${code} ${message} ${details}`
//  - src/retrieval/graphRetriever.js: `GraphRetriever: failed to fetch graph rows: ${error.message}`
//  - undici: TypeError("fetch failed") with `cause.code`
//  - ollama client: `model "<name>" not found, try pulling it first`
const VECTOR_TRANSIENT = new Error("Error searching for documents: PGRST303 JWT issued at future null");
const GRAPH_TRANSIENT = new Error("GraphRetriever: failed to fetch graph rows: JWT issued at future");
const GRAPH_FETCH_FAILED = new Error("GraphRetriever: failed to fetch graph rows: TypeError: fetch failed");
const MODEL = new Error('model "llama3.1:8b" not found, try pulling it first');
function fetchFailed(code = "ECONNREFUSED") {
  const e = new TypeError("fetch failed");
  e.cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:11434"), { code });
  return e;
}

test("transient Supabase errors from vector and graph paths are detected", () => {
  assert.equal(isTransientSupabaseError(VECTOR_TRANSIENT), true);
  assert.equal(isTransientSupabaseError(GRAPH_TRANSIENT), true);
  assert.equal(isTransientSupabaseError(new Error("something else")), false);
  assert.equal(classifyError(GRAPH_TRANSIENT, { phase: "retrieve", ...quiet }).code, "SUPABASE_TRANSIENT");
});

test("graph fetch failure during retrieve -> SUPABASE_UNAVAILABLE", () => {
  const c = classifyError(GRAPH_FETCH_FAILED, { phase: "retrieve", ...quiet });
  assert.equal(c.status, 503);
  assert.equal(c.code, "SUPABASE_UNAVAILABLE");
});

test("fetch failed in embed/generate/retrieve -> OLLAMA_UNAVAILABLE", () => {
  for (const phase of ["embed", "generate", "retrieve"]) {
    const c = classifyError(fetchFailed(), { phase, ...quiet });
    assert.equal(c.status, 503, phase);
    assert.equal(c.code, "OLLAMA_UNAVAILABLE", phase);
  }
});

test("fetch failed in the supabase phase -> SUPABASE_UNAVAILABLE", () => {
  assert.equal(classifyError(fetchFailed(), { phase: "supabase", ...quiet }).code, "SUPABASE_UNAVAILABLE");
});

test("missing model -> MODEL_MISSING with details.model", () => {
  const c = classifyError(MODEL, { phase: "generate", ...quiet });
  assert.equal(c.code, "MODEL_MISSING");
  assert.deepEqual(c.details, { model: "llama3.1:8b" });
});

test("ApiError passes through with its status, code, hint and details", () => {
  const c = classifyError(new ApiError(409, "BUSY", "busy", { hint: "wait", details: { tag: "x" } }), quiet);
  assert.deepEqual(c, { status: 409, code: "BUSY", message: "busy", hint: "wait", details: { tag: "x" } });
});

test("unknown errors become INTERNAL, generic message, original logged not returned", () => {
  const logged = [];
  const c = classifyError(new Error("secret internals /home/x"), { phase: "fs", log: (...a) => logged.push(a) });
  assert.equal(c.status, 500);
  assert.equal(c.code, "INTERNAL");
  assert.doesNotMatch(JSON.stringify(c), /internals/);
  assert.equal(logged.length, 1);
});

test("scrubSecrets removes configured secrets, URLs and JWTs", () => {
  const key = "sbp-very-secret-service-key";
  const url = "https://abcd.supabase.co";
  const jwt = "eyJhbGciOi.eyJyb2xlIjoi.c2lnbmF0dXJl";
  const out = scrubSecrets(`bad ${key} at ${url}/rest/v1/x and ${jwt}`, { secrets: [key, url] });
  assert.doesNotMatch(out, /very-secret|supabase\.co|eyJ/);
});

test("classifyError scrubs secrets from outgoing messages", () => {
  const key = "sbp-very-secret-service-key";
  const c = classifyError(new ApiError(400, "X", `oops ${key}`), { secrets: [key] });
  assert.doesNotMatch(c.message, /very-secret/);
});
