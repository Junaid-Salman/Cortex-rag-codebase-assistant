import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRegistry } from "./registry.js";

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cortex-reg-"));
  return { dir, reg: createRegistry({ file: path.join(dir, "sub", "registry.json") }) };
}

test("registry round-trips entries and merges patches", () => {
  const { dir, reg } = fresh();
  assert.deepEqual(reg.list(), []);
  reg.upsert("shop", { repoPath: "/r/shop", name: "shop" });
  reg.upsert("shop", { state: "indexing", pid: 42 });
  const e = reg.get("shop");
  assert.equal(e.repoPath, "/r/shop");
  assert.equal(e.state, "indexing");
  assert.equal(e.pid, 42);
  assert.equal(e.chunker, "ast");
  assert.equal(e.attached, false);
  assert.equal(reg.get("nope"), null);
  assert.equal(reg.list().length, 1);
  // A second registry over the same file sees the data (it is on disk).
  assert.equal(createRegistry({ file: reg.file }).get("shop").pid, 42);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("registry writes atomically: no temp file is left behind", () => {
  const { dir, reg } = fresh();
  reg.upsert("a", {});
  reg.upsert("b", {});
  assert.deepEqual(fs.readdirSync(path.dirname(reg.file)), ["registry.json"]);
  JSON.parse(fs.readFileSync(reg.file, "utf8"));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("recoverOnBoot: live pid stays indexing + orphan, dead or missing pid becomes partial", () => {
  const { dir, reg } = fresh();
  reg.upsert("alive", { state: "indexing", pid: 111 });
  reg.upsert("dead", { state: "indexing", pid: 222 });
  reg.upsert("nopid", { state: "indexing" });
  reg.upsert("fine", { state: "ready" });
  const changes = reg.recoverOnBoot({ isAlive: (pid) => pid === 111 });
  assert.deepEqual(changes.map((c) => `${c.tag}:${c.outcome}`).sort(), [
    "alive:orphan",
    "dead:partial",
    "nopid:partial",
  ]);
  assert.equal(reg.get("alive").state, "indexing");
  assert.equal(reg.get("alive").orphan, true);
  assert.equal(reg.get("dead").state, "partial");
  assert.equal(reg.get("dead").lastJob, "interrupted");
  assert.equal(reg.get("dead").pid, null);
  assert.equal(reg.get("nopid").state, "partial");
  assert.equal(reg.get("fine").state, "ready");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("registry refuses an unrecognised file", () => {
  const { dir, reg } = fresh();
  fs.mkdirSync(path.dirname(reg.file), { recursive: true });
  fs.writeFileSync(reg.file, JSON.stringify({ version: 9 }));
  assert.throws(() => reg.list(), /Unrecognised/);
  fs.rmSync(dir, { recursive: true, force: true });
});
