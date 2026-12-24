// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { jobSteps } from "./jobStages.js";

const states = (job) => jobSteps(job).steps.map((s) => s.state);
const ast = (stage, status = "running", stats = {}) => ({ chunker: "ast", stage, status, stats });

test("AST: each API stage lights the right step", () => {
  assert.deepEqual(states(ast("starting")), ["active", "pending", "pending", "pending"]);
  assert.deepEqual(states(ast("scanning")), ["active", "pending", "pending", "pending"]);
  assert.deepEqual(states(ast("embedding")), ["done", "active", "pending", "pending"]);
  assert.deepEqual(states(ast("chunks-stored")), ["done", "done", "done", "active"]);
  assert.deepEqual(states(ast("graph-stored")), ["done", "done", "done", "done"]);
  assert.deepEqual(states(ast("done", "succeeded")), ["done", "done", "done", "done"]);
});

test("naive: three steps, the graph row is gone, chunks-stored is everything done", () => {
  const naive = (stage, status = "running") => ({ chunker: "naive", stage, status, stats: {} });
  assert.equal(jobSteps(naive("scanning")).total, 3);
  assert.deepEqual(states(naive("embedding")), ["done", "active", "pending"]);
  assert.deepEqual(states(naive("chunks-stored")), ["done", "done", "done"]);
  assert.deepEqual(states(naive("done-naive", "succeeded")), ["done", "done", "done"]);
});

test("labels read 'Step n of N' and never carry a percentage", () => {
  assert.equal(jobSteps(ast("scanning")).label, "Step 1 of 4");
  assert.equal(jobSteps(ast("embedding")).label, "Step 2 of 4");
  assert.equal(jobSteps(ast("chunks-stored")).label, "Step 4 of 4");
  assert.equal(jobSteps(ast("done", "succeeded")).label, "Step 4 of 4");
  for (const stage of ["starting", "embedding", "done"]) assert.doesNotMatch(jobSteps(ast(stage)).label, /%/);
  assert.equal(jobSteps(ast("embedding")).done, 1);
});

test("failed and cancelled jobs mark the step they stopped in, earlier steps done, later pending", () => {
  assert.deepEqual(states(ast("embedding", "failed")), ["done", "failed", "pending", "pending"]);
  assert.deepEqual(states(ast("embedding", "cancelled")), ["done", "stopped", "pending", "pending"]);
  assert.deepEqual(states(ast("scanning", "failed")), ["failed", "pending", "pending", "pending"]);
  assert.deepEqual(states(ast("chunks-stored", "cancelled")), ["done", "done", "done", "stopped"]);
  // Died after the last stage: the last step takes the blame.
  assert.deepEqual(states(ast("done", "failed")), ["done", "done", "done", "failed"]);
});

test("details: files found, chunks and graph rows appear once known", () => {
  const embedding = jobSteps(ast("embedding", "running", { files: 87, chunks: 412 })).steps;
  assert.equal(embedding[0].detail, "87 files found");
  assert.equal(embedding[1].detail, "412 chunks · usually the slowest step");
  assert.equal(embedding[2].detail, "");
  const done = jobSteps(ast("graph-stored", "succeeded", { files: 87, chunks: 412, graphRows: 1500 })).steps;
  assert.equal(done[3].detail, "1500 graph rows");
});

test("a missing job is a harmless first step", () => {
  assert.equal(jobSteps(null).steps[0].state, "active");
});
