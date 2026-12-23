import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calleesOf,
  callersOf,
  definitionsOf,
  importersOf,
  importsOf,
  neighbours,
  resolveImport,
  symbolsInFile,
} from "./graphQueries.js";
import { loadGraphRows } from "./loadGraphRows.js";

// Rows in the shape `buildGraph.js` writes.
const fn = (name, file, start_line, end_line) => ({
  kind: "function",
  name,
  scope: null,
  file,
  start_line,
  end_line,
  data: null,
});
const ref = (name, scope, file, line) => ({
  kind: "reference",
  name,
  scope,
  file,
  start_line: line,
  end_line: line,
  data: null,
});
const imp = (file, source) => ({
  kind: "import",
  name: null,
  scope: null,
  file,
  start_line: null,
  end_line: null,
  data: { source },
});

const rows = [
  fn("protect", "middleware/auth.js", 5, 30),
  fn("login", "controllers/authController.js", 10, 40),
  fn("helper", "utils/a.js", 1, 3),
  fn("helper", "utils/b.js", 1, 9),
  fn("noRange", "x.js", null, null),
  ref("protect", "<module>", "routes/followRoutes.js", 7),
  ref("protect", "setup", "routes/userRoutes.js", 3),
  ref("login", "<module>", "routes/authRoutes.js", 4),
  ref("protect", "login", "controllers/authController.js", 22),
  ref("console", "protect", "middleware/auth.js", 8),
  imp("routes/followRoutes.js", "../middleware/auth"),
  imp("routes/followRoutes.js", "express"),
  imp("routes/userRoutes.js", "../middleware/auth.js"),
  imp("controllers/authController.js", "../utils"),
  imp("utils/index.js", "./a"),
];

test("definitionsOf returns W1 symbols, case-insensitively", () => {
  assert.deepEqual(definitionsOf(rows, "PROTECT"), [
    { name: "protect", file: "middleware/auth.js", startLine: 5, endLine: 30 },
  ]);
});

test("symbols without lines have null startLine/endLine", () => {
  assert.deepEqual(symbolsInFile(rows, "x.js"), [{ name: "noRange", file: "x.js", startLine: null, endLine: null }]);
  assert.deepEqual(
    symbolsInFile(rows, "middleware/auth.js").map((s) => s.name),
    ["protect"],
  );
});

test("callersOf lists reference sites incl. <module> scope", () => {
  const callers = callersOf(rows, "protect");
  assert.deepEqual(callers, [
    { file: "routes/followRoutes.js", line: 7, scope: "<module>" },
    { file: "routes/userRoutes.js", line: 3, scope: "setup" },
    { file: "controllers/authController.js", line: 22, scope: "login" },
  ]);
});

test("calleesOf joins callees to their definitions", () => {
  const callees = calleesOf(rows, "login");
  assert.equal(callees.length, 1);
  assert.equal(callees[0].name, "protect");
  assert.deepEqual(callees[0].callSites, [{ file: "controllers/authController.js", line: 22 }]);
  assert.equal(callees[0].definitions[0].startLine, 5);
  // `console` is not defined anywhere: no definitions.
  assert.deepEqual(calleesOf(rows, "protect")[0].definitions, []);
});

test("same name in two files -> ambiguous with every definition", () => {
  const n = neighbours(rows, { symbol: "helper" });
  assert.equal(n.ambiguous, true);
  assert.equal(n.definitions.length, 2);
  assert.equal(neighbours(rows, { symbol: "protect" }).ambiguous, false);
});

test("resolveImport: missing extension, explicit extension, index.js, bare and unresolved", () => {
  const known = new Set(rows.map((r) => r.file));
  assert.equal(resolveImport("routes/followRoutes.js", "../middleware/auth", known), "middleware/auth.js");
  assert.equal(resolveImport("routes/userRoutes.js", "../middleware/auth.js", known), "middleware/auth.js");
  assert.equal(resolveImport("controllers/authController.js", "../utils", known), "utils/index.js");
  assert.equal(resolveImport("routes/a.js", "express", known), null);
  assert.equal(resolveImport("routes/a.js", "./nope", known), null);
});

test("importsOf marks bare imports external and resolves relative ones", () => {
  const imports = importsOf(rows, "routes/followRoutes.js");
  assert.deepEqual(imports, [
    { specifier: "../middleware/auth", resolvedFile: "middleware/auth.js", external: false },
    { specifier: "express", resolvedFile: null, external: true },
  ]);
});

test("importersOf uses real resolution", () => {
  assert.deepEqual(
    importersOf(rows, "middleware/auth.js").map((i) => i.file),
    ["routes/followRoutes.js", "routes/userRoutes.js"],
  );
  assert.deepEqual(
    importersOf(rows, "utils/a.js").map((i) => i.file),
    ["utils/index.js"],
  );
  assert.deepEqual(importersOf(rows, "routes/authRoutes.js"), []);
});

test("neighbours for a file and argument validation", () => {
  const n = neighbours(rows, { file: "middleware/auth.js" });
  assert.equal(n.symbolsInFile[0].name, "protect");
  assert.equal(n.importers.length, 2);
  assert.throws(() => neighbours(rows, {}), /symbol/);
});

// ---- loadGraphRows ----

/** Fake Supabase client: `total` rows with ids 1..total, server returns at most `cap` rows per request. */
function fakeClient({ total, cap = 1000, failOn = {} }) {
  const calls = { order: [], ranges: [] };
  const all = Array.from({ length: total }, (_, i) => ({ id: i + 1, repo: "t", kind: "function" }));
  let attempt = 0;
  const client = {
    calls,
    from() {
      const q = {
        select: () => q,
        eq: () => q,
        order: (col) => (calls.order.push(col), q),
        range: (a, b) => {
          calls.ranges.push([a, b]);
          q.a = a;
          q.b = b;
          return q;
        },
        then(resolve) {
          attempt++;
          if (failOn[attempt]) return resolve({ data: null, error: { message: failOn[attempt] } });
          const end = Math.min(q.b, q.a + cap - 1);
          resolve({ data: all.slice(q.a, end + 1), error: null });
        },
      };
      return q;
    },
  };
  return client;
}
const noWait = { retry: { sleep: async () => {} } };

test("loadGraphRows: 1003 rows, pageSize 1000 -> 3 calls, last empty", async () => {
  const client = fakeClient({ total: 1003 });
  const out = await loadGraphRows(client, "t", noWait);
  assert.equal(out.length, 1003);
  assert.equal(client.calls.ranges.length, 3);
  assert.ok(client.calls.order.every((c) => c === "id"));
});

test("loadGraphRows: exactly 1000 rows stops on the empty second page", async () => {
  const client = fakeClient({ total: 1000 });
  const out = await loadGraphRows(client, "t", noWait);
  assert.equal(out.length, 1000);
  assert.equal(client.calls.ranges.length, 2);
});

test("loadGraphRows: server cap 250 < pageSize 1000 still returns every row once", async () => {
  const client = fakeClient({ total: 1003, cap: 250 });
  const out = await loadGraphRows(client, "t", noWait);
  assert.equal(out.length, 1003);
  assert.equal(new Set(out.map((r) => r.id)).size, 1003);
});

test("loadGraphRows retries a transient error on page 2", async () => {
  // Attempt 1 = page 1, attempt 2 = page 2 (fails), attempt 3 = page 2 again.
  const client = fakeClient({ total: 1500, failOn: { 2: "PGRST303 JWT issued at future" } });
  const out = await loadGraphRows(client, "t", noWait);
  assert.equal(out.length, 1500);
});

test("loadGraphRows does not retry a non-transient error", async () => {
  const client = fakeClient({ total: 10, failOn: { 1: "permission denied" } });
  await assert.rejects(loadGraphRows(client, "t", noWait), /permission denied/);
});
