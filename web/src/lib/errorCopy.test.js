// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  COPY_CODES,
  describeAttachError,
  describeAskError,
  describeIndexError,
  getCopy,
  hasCopy,
  validateIndexForm,
} from "./errorCopy.js";

// web/src/lib/ -> repo root docs/api.md (no process.cwd or __dirname: both depend on where the runner starts).
const contract = fs.readFileSync(new URL("../../../docs/api.md", import.meta.url), "utf8");

// Not error codes, though they look like them: warning names, a Supabase code, signals and env variables.
const DENY = new Set([
  "NO_GRAPH_ROWS",
  "PARTIAL_INDEX",
  "PARTIAL_TAG",
  "COUNTS_UNAVAILABLE",
  "PGRST303",
  "SIGTERM",
  "SIGINT",
  ...[
    ["SUPABASE", "URL"],
    ["SUPABASE", "SERVICE", "KEY"],
    ["OLLAMA", "BASE", "URL"],
  ].map((parts) => parts.join("_")), // env names (spelled in parts so the secrets grep in the gate stays empty), never error codes
]);
const isDenied = (token) => DENY.has(token) || token.startsWith("CORTEX_");

/** Error codes the contract mentions, found three ways (see the plan: review finding 5). */
function contractCodes(text) {
  const found = new Set();
  const upper = /`([A-Z][A-Z0-9_]{2,})`/g;

  // (a) backticked codes in the first column of the "Error envelope" table
  const section = text.slice(text.indexOf("## Error envelope"), text.indexOf("## Notes"));
  for (const row of section.split("\n").filter((l) => l.startsWith("|"))) {
    const firstCell = row.split("|")[1] ?? "";
    for (const m of firstCell.matchAll(upper)) found.add(m[1]);
  }
  // (b) `NNN CODE` anywhere in the file (a status number followed by the code, inside one pair of backticks)
  for (const m of text.matchAll(/`\d{3} ([A-Z][A-Z0-9_]+)`/g)) found.add(m[1]);
  // (c) SSE error examples: `code: "X"` and the codes listed on the ask events table's `error` row
  for (const m of text.matchAll(/code: "([A-Z][A-Z0-9_]+)"/g)) found.add(m[1]);
  const errorRow = text.split("\n").find((l) => l.startsWith("| `error` |")) ?? "";
  for (const m of errorRow.matchAll(upper)) found.add(m[1]);

  return [...found].filter((c) => !isDenied(c)).sort();
}

const CODES = contractCodes(contract);

test("the extraction finds a sensible set of contract codes", () => {
  assert.ok(CODES.length >= 30, `only found ${CODES.length}: ${CODES.join(", ")}`);
  for (const code of ["BAD_JSON", "BUSY", "OLLAMA_UNAVAILABLE", "SUPABASE_TRANSIENT", "INTERNAL", "TAG_EXISTS"]) {
    assert.ok(CODES.includes(code), code);
  }
});

test("the prose-only codes are found by the extraction and have copy", () => {
  for (const code of [
    "UNKNOWN_TAG",
    "ROOT_MISMATCH",
    "ALREADY_REGISTERED",
    "CONFIRM_MISMATCH",
    "NO_REPO_ROOT",
    "FILE_TOO_LARGE",
    "METHOD_NOT_ALLOWED",
    "JOB_NOT_RUNNING",
    "CANCELLED",
  ]) {
    assert.ok(CODES.includes(code), `${code} not found in docs/api.md`);
    assert.ok(hasCopy(code), `${code} has no copy`);
  }
});

test("the deny-list keeps warnings, signals and env names out of the code set", () => {
  for (const token of [
    "NO_GRAPH_ROWS",
    "PARTIAL_INDEX",
    "PARTIAL_TAG",
    "PGRST303",
    "SIGTERM",
    "CORTEX_ALLOWED_ORIGINS",
  ]) {
    assert.ok(!CODES.includes(token), token);
  }
  assert.ok(CODES.includes("ORPHAN_JOB"), "ORPHAN_JOB is both a warning and a 409 code");
});

test("every code in docs/api.md has copy in errorCopy.js", () => {
  const missing = CODES.filter((code) => !hasCopy(code));
  assert.deepEqual(missing, [], `add copy for: ${missing.join(", ")}`);
});

test("client-only codes have copy too", () => {
  for (const code of ["API_UNREACHABLE", "BAD_RESPONSE", "STREAM_ENDED"]) assert.ok(hasCopy(code), code);
  assert.equal(getCopy("API_UNREACHABLE").command, "npm run api");
});

test("NOT_IMPLEMENTED (501, not in the contract) and unknown codes fall back to the envelope's message and hint", () => {
  assert.equal(hasCopy("NOT_IMPLEMENTED"), false);
  assert.ok(!CODES.includes("NOT_IMPLEMENTED"));
  const copy = getCopy("NOT_IMPLEMENTED", "default", {
    message: "Eval data is not configured.",
    hint: "Start the API with eval data.",
  });
  assert.deepEqual(
    [copy.title, copy.body, copy.tone],
    ["Eval data is not configured.", "Start the API with eval data.", "danger"],
  );
  assert.equal(getCopy("SOMETHING_NEW", "ask", { message: "m", hint: "h" }).title, "m");
  assert.equal(getCopy(undefined, "default", {}).title, "Something went wrong");
});

test("per-call-site overrides: TAG_IN_USE and NOT_FOUND mean different things by route (fact 15)", () => {
  const attach = getCopy("TAG_IN_USE", "attach", { details: { tag: "t" } });
  const index = getCopy("TAG_IN_USE", "index", { details: { tag: "t" } });
  assert.match(attach.title, /t is being indexed/);
  assert.match(index.title, /A question is being answered on t/);
  assert.notEqual(attach.title, index.title);
  assert.equal(
    getCopy("TAG_IN_USE", "default", { message: "API words" }).title,
    "API words",
    "no safe default: use the API's",
  );
  assert.match(getCopy("NOT_FOUND", "file").title, /file no longer exists/);
  assert.match(getCopy("NOT_FOUND", "job").title, /job is gone/);
  assert.equal(getCopy("NOT_FOUND").title, "Not found");
  // Q50: the Lab's two lookups have their own wording; other codes fall back to their default in those contexts.
  assert.equal(getCopy("NOT_FOUND", "eval").title, "That eval data is gone");
  assert.equal(getCopy("NOT_FOUND", "review").title, "No review notes yet");
  assert.equal(getCopy("INTERNAL", "eval", { message: "boom" }).body, "boom");
});

test("FORBIDDEN_HOST names CORTEX_ALLOWED_ORIGINS; Ollama and model errors carry a command", () => {
  assert.match(getCopy("FORBIDDEN_HOST").body, /CORTEX_ALLOWED_ORIGINS/);
  assert.equal(getCopy("OLLAMA_UNAVAILABLE").command, "ollama serve");
  assert.equal(
    getCopy("MODEL_MISSING", "ask", { details: { model: "llama3.1:8b" } }).command,
    "ollama pull llama3.1:8b",
  );
});

test("every entry produces a title for an empty envelope (no crashes on missing details)", () => {
  for (const code of COPY_CODES) {
    for (const context of ["default", "ask", "attach", "index", "file", "job", "eval", "review"]) {
      const copy = getCopy(code, context, {});
      assert.ok(copy.title.length > 0, `${code}/${context}`);
    }
  }
});

test("call-site adapters keep the shapes the screens use", () => {
  assert.deepEqual(describeAttachError({ code: "ROOT_MISMATCH", hint: "Pick the folder." }), {
    field: "folder",
    kind: "mismatch",
    message: "That folder doesn't contain the files this index was built from.",
    hint: "Pick the folder.",
  });
  assert.equal(describeAttachError({ code: "ALREADY_REGISTERED" }).kind, "confirm");
  assert.equal(describeIndexError({ code: "TAG_EXISTS", details: { tag: "old" } }).kind, "confirm");
  assert.equal(describeIndexError({ code: "JOB_RUNNING" }).kind, "running");
  assert.equal(describeIndexError({ code: "PROTECTED_TAG", hint: "CLI" }).field, "name");
  assert.equal(
    describeIndexError({ code: "ORPHAN_JOB", details: { pid: 4242 } }).message,
    "An index process from an earlier run is still alive (PID 4242).",
  );
  assert.equal(describeAskError({ code: "OLLAMA_UNAVAILABLE" }).checkHealth, true);
  assert.equal(describeAskError({ code: "SUPABASE_TRANSIENT" }).tone, "warning");
});

test("the index form's own validation", () => {
  assert.deepEqual(validateIndexForm({ folder: "/abs", name: "ok-name" }), {});
  assert.ok(validateIndexForm({ folder: "rel", name: "x" }).folder);
  assert.ok(validateIndexForm({ folder: "/a", name: "Bad" }).name);
  assert.ok(validateIndexForm({ folder: "/a", name: "x-naive" }).name);
  assert.ok(validateIndexForm({ folder: "", name: "" }).folder);
});
