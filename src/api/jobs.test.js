import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { createJobManager, parseProgressLine } from "./jobs.js";
import { createRegistry } from "./registry.js";

const KEY = "sbp-fake-service-key-123456";
const URL_ = "https://fakeproject.supabase.co";

/** A fake child process: stdout/stderr streams, a pid, kill() that records the signal. */
function fakeChild(pid = 4242) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.signals = [];
  child.kill = (sig) => child.signals.push(sig);
  child.exit = (code) => child.emit("close", code);
  return child;
}

function setup(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cortex-jobs-"));
  const registry = createRegistry({ file: path.join(dir, "registry.json") });
  const spawned = [];
  const spawn = (cmd, args, opts) => {
    const child = fakeChild(1000 + spawned.length);
    spawned.push({ cmd, args, opts, child });
    return child;
  };
  const jobs = createJobManager({
    registry,
    cliPath: "/cortex/src/cli.js",
    cwd: "/cortex",
    spawn,
    secrets: [KEY, URL_],
    now: () => Date.parse("2026-12-23T10:00:00Z"),
    ...over,
  });
  return { dir, registry, spawned, jobs };
}
const tick = () => new Promise((r) => setImmediate(r));
const begin = (jobs, tag = "shop", chunker = "ast", name = "shop") =>
  jobs.start(jobs.reserve(tag), { repoPath: "/real/repo", name, chunker });

// The exact console.log strings of src/ingest/buildIndex.js · buildIndex. If a log line
// there changes, these fail and the stage regexes in jobs.js must follow.
const LOG = {
  found: "Found 12 files in /real/repo",
  split: "Split into 34 chunks. Embedding + uploading to Supabase...",
  stored: "✅ Indexed 34 chunks from 12 files into Supabase.",
  skip: "Skipping code graph (naive chunker is a baseline for evaluation only).",
  graph: "✅ Indexed 77 graph rows (functions/references/imports) into Supabase.",
};

test("parseProgressLine understands every buildIndex log line", () => {
  assert.deepEqual(parseProgressLine(LOG.found), { stage: "scanning", stats: { files: 12 } });
  assert.deepEqual(parseProgressLine(LOG.split), { stage: "embedding", stats: { chunks: 34 } });
  assert.deepEqual(parseProgressLine(LOG.stored), { stage: "chunks-stored", stats: { chunks: 34, files: 12 } });
  assert.deepEqual(parseProgressLine(LOG.skip), { stage: "done-naive" });
  assert.deepEqual(parseProgressLine(LOG.graph), { stage: "graph-stored", stats: { graphRows: 77 } });
  assert.equal(parseProgressLine("something else"), null);
});

test("start spawns the CLI with an argv array in the Cortex root and records the pid", async () => {
  const { registry, spawned, jobs } = setup();
  const job = begin(jobs, "shop-naive", "naive", "shop");
  const [s] = spawned;
  assert.equal(s.cmd, process.execPath);
  assert.deepEqual(s.args, ["/cortex/src/cli.js", "index", "/real/repo", "shop-naive", "--chunker", "naive"]);
  assert.equal(s.opts.cwd, "/cortex");
  assert.ok(!("shell" in s.opts));
  const e = registry.get("shop-naive");
  assert.equal(e.state, "indexing");
  assert.equal(e.pid, 1000);
  assert.equal(job.status, "running");
});

test("success: stages are parsed, registry becomes ready with indexedAt, pid cleared", async () => {
  const { registry, spawned, jobs } = setup();
  const job = begin(jobs);
  const events = [];
  jobs.subscribe(job.id, (e) => events.push(e));
  const { child } = spawned[0];
  child.stdout.write(`${LOG.found}\n${LOG.split}\n${LOG.stored}\n`);
  child.stdout.write(`${LOG.graph.slice(0, 20)}`); // a line split across chunks
  child.stdout.write(`${LOG.graph.slice(20)}\n`);
  await tick();
  assert.equal(jobs.get(job.id).stage, "graph-stored");
  assert.deepEqual(jobs.get(job.id).stats, { files: 12, chunks: 34, graphRows: 77 });
  child.exit(0);
  const done = jobs.get(job.id);
  assert.equal(done.status, "succeeded");
  assert.equal(done.stage, "done");
  const e = registry.get("shop");
  assert.equal(e.state, "ready");
  assert.equal(e.indexedAt, "2026-12-23T10:00:00.000Z");
  assert.equal(e.pid, null);
  assert.equal(events.at(-1).type, "end");
  assert.ok(events.some((x) => x.type === "log"));
});

test("naive chunker run ends at done-naive then succeeded", async () => {
  const { spawned, jobs } = setup();
  const job = begin(jobs, "shop-naive", "naive");
  spawned[0].child.stdout.write(`${LOG.stored}\n${LOG.skip}\n`);
  await tick();
  assert.equal(jobs.get(job.id).stage, "done-naive");
});

test("failure keeps the last 20 stderr lines and marks the tag partial", async () => {
  const { registry, spawned, jobs } = setup();
  const job = begin(jobs);
  const { child } = spawned[0];
  for (let i = 1; i <= 25; i++) child.stderr.write(`noise ${i}\n`);
  child.stderr.write("Error: Failed to insert chunks: database is over its 500 MB free-tier size limit\n");
  await tick();
  child.exit(1);
  const j = jobs.get(job.id);
  assert.equal(j.status, "failed");
  assert.equal(j.exitCode, 1);
  assert.equal(j.stderrTail.length, 20);
  assert.match(j.stderrTail.at(-1), /free-tier size limit/);
  assert.deepEqual(j.warnings, ["PARTIAL_TAG"]);
  assert.equal(registry.get("shop").state, "partial");
});

test("cancel sends SIGTERM, marks the tag partial at once, and the slot frees on exit", async () => {
  const { registry, spawned, jobs } = setup();
  const job = begin(jobs);
  const out = jobs.cancel(job.id);
  assert.equal(out.status, "cancelled");
  assert.deepEqual(spawned[0].child.signals, ["SIGTERM"]);
  assert.equal(registry.get("shop").state, "partial");
  assert.throws(() => jobs.reserve("other"), { code: "JOB_RUNNING" }); // child has not exited yet
  spawned[0].child.exit(null);
  assert.equal(jobs.get(job.id).status, "cancelled"); // exit does not overwrite it
  assert.equal(registry.get("shop").state, "partial");
  jobs.reserve("other").release();
  assert.throws(() => jobs.cancel(job.id), { code: "JOB_NOT_RUNNING" });
});

test("only one job runs at a time; reserve is synchronous and release frees it", () => {
  const { jobs } = setup();
  const t = jobs.reserve("a");
  assert.equal(jobs.isTagReserved("a"), true);
  assert.throws(() => jobs.reserve("a"), { code: "JOB_RUNNING" }); // same tick, same tag
  assert.throws(() => jobs.reserve("b"), { code: "JOB_RUNNING" });
  t.release();
  assert.equal(jobs.isTagReserved("a"), false);
  jobs.reserve("b").release();
});

test("a running job reserves its tag; JOB_RUNNING for a second job", () => {
  const { jobs } = setup();
  begin(jobs, "shop");
  assert.equal(jobs.isTagReserved("shop"), true);
  assert.equal(jobs.isTagReserved("other"), false);
  assert.throws(() => jobs.reserve("other"), { code: "JOB_RUNNING" });
  assert.ok(jobs.activeJobFor("shop"));
  assert.equal(jobs.activeJobFor("other"), null);
});

test("a spawn that throws releases the reservation", () => {
  const { jobs } = setup({
    spawn: () => {
      throw new Error("ENOENT");
    },
  });
  assert.throws(() => begin(jobs), /ENOENT/);
  jobs.reserve("shop").release();
});

test("orphan: a live recorded pid blocks the tag (ORPHAN_JOB); a dead one leaves it partial and accepts a job", () => {
  const a = setup();
  a.registry.upsert("shop", { state: "indexing", pid: 555 });
  a.registry.recoverOnBoot({ isAlive: () => true });
  assert.equal(a.jobs.isTagReserved("shop"), true);
  assert.throws(() => a.jobs.reserve("shop"), { code: "ORPHAN_JOB" });

  const b = setup();
  b.registry.upsert("shop", { state: "indexing", pid: 555 });
  b.registry.recoverOnBoot({ isAlive: () => false });
  assert.equal(b.registry.get("shop").state, "partial");
  assert.equal(b.jobs.isTagReserved("shop"), false);
  assert.equal(begin(b.jobs).status, "running");
});

test("no secret leaks: key and URL from stdout/stderr never reach the snapshot, log events or stderr tail", async () => {
  const { spawned, jobs } = setup();
  const job = begin(jobs);
  const events = [];
  jobs.subscribe(job.id, (e) => events.push(e));
  const { child } = spawned[0];
  child.stdout.write(`connecting to ${URL_}/rest/v1 with ${KEY}\n`);
  child.stderr.write(`Error: request to ${URL_}/rest/v1/code_chunks failed, key ${KEY}\n`);
  await tick();
  child.exit(1);
  const all = JSON.stringify({ snapshot: jobs.get(job.id), list: jobs.list(), events });
  assert.ok(!all.includes(KEY), "key leaked");
  assert.ok(!all.includes("fakeproject"), "url leaked");
  assert.ok(all.includes("connecting to"), "line was kept, just scrubbed");
});

test("shutdown kills the running child and marks its tag partial", () => {
  const { registry, spawned, jobs } = setup();
  begin(jobs);
  jobs.shutdown();
  assert.deepEqual(spawned[0].child.signals, ["SIGTERM"]);
  assert.equal(registry.get("shop").state, "partial");
  assert.equal(registry.get("shop").pid, null);
});

test("only the last 20 jobs are kept", () => {
  const { spawned, jobs } = setup();
  for (let i = 0; i < 25; i++) {
    begin(jobs, `t${i}`);
    spawned.at(-1).child.exit(0);
  }
  assert.equal(jobs.list().length, 20);
});
