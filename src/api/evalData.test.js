import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEvalData } from "./evalData.js";
import { aggregate } from "../eval/metrics.js";

let tmp, repo, resultsDir, answersDir, datasetPath;

const row = (id, type, hit, recall, precision, rr) => ({
  id,
  type,
  retrieved: ["a.js"],
  expected: ["a.js"],
  hit,
  recall,
  precision,
  rr,
});
const RUN = {
  dataset: "/x/dataset.json",
  status: "reviewed",
  repo: "shop",
  ks: [5, 10],
  runs: {
    5: {
      ast: [row("q1", "semantic", 1, 1, 0.5, 1), row("q2", "structural", 0, 0, 0, 0)],
      hybrid: [row("q1", "semantic", 1, 1, 0.5, 1), row("q2", "structural", 1, 1, 0.25, 0.5)],
    },
    10: { ast: [row("q1", "semantic", 1, 1, 0.5, 1)], hybrid: [row("q1", "semantic", 1, 1, 0.5, 1)] },
  },
};

before(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cortex-evaldata-")));
  repo = path.join(tmp, "repo");
  resultsDir = path.join(tmp, "results");
  answersDir = path.join(tmp, "answers");
  for (const d of [path.join(repo, "routes"), resultsDir, answersDir]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(repo, "routes", "a.js"), "1\n2\n3\n");
  fs.writeFileSync(
    path.join(resultsDir, "eval-2026-10-15T16-13-49-031Z.json"),
    JSON.stringify({ ...RUN, repo: "older" }),
  );
  fs.writeFileSync(path.join(resultsDir, "eval-2026-10-16T11-54-48-975Z.json"), JSON.stringify(RUN));
  fs.writeFileSync(path.join(resultsDir, "notes.txt"), "ignored");
  datasetPath = path.join(tmp, "dataset.json");
  fs.writeFileSync(
    datasetPath,
    JSON.stringify({
      repo: "shop",
      sourceRepoPath: repo,
      status: "reviewed",
      notes: ["x"],
      questions: [{ id: "q1", type: "semantic", question: "Why?", expectedFiles: ["routes/a.js"], evidence: "a.js:1" }],
    }),
  );
  fs.writeFileSync(
    path.join(answersDir, "answers-cited.json"),
    JSON.stringify({
      repo: "shop",
      promptVersion: "cited",
      model: "llama3.1:8b",
      answers: [
        {
          id: "q1",
          type: "semantic",
          question: "Why?",
          expectedFiles: ["routes/a.js"],
          seconds: 3,
          answer: "See routes/a.js (lines 1-3).",
          context: [{ source: "routes/a.js", startLine: 1, endLine: 3, files: null, text: "1\n2\n3" }],
        },
      ],
    }),
  );
  fs.writeFileSync(path.join(answersDir, "review.md"), "# Review\n");
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const make = (over = {}) =>
  createEvalData({
    resultsDir,
    answersDir,
    datasetPath,
    getRepoFiles: async () => ["routes/a.js"],
    ...over,
  });
const code = async (fn) => {
  try {
    await fn();
  } catch (err) {
    return err.code;
  }
  return null;
};

test("listRuns: newest first with createdAt, repo, ks and configs; non-eval files ignored", () => {
  const runs = make().listRuns();
  assert.deepEqual(
    runs.map((r) => r.id),
    ["eval-2026-10-16T11-54-48-975Z", "eval-2026-10-15T16-13-49-031Z"],
  );
  assert.equal(runs[0].createdAt, "2026-10-16T11:54:48.975Z");
  assert.deepEqual(runs[0].configs, ["ast", "hybrid"]);
  assert.deepEqual(runs[0].ks, [5, 10]);
  assert.equal(runs[1].repo, "older");
});

test("getRun summaries equal aggregate() output, overall and by type", () => {
  const { summary, perQuestion, meta } = make().getRun("eval-2026-10-16T11-54-48-975Z");
  assert.deepEqual(summary[5].overall.hybrid, aggregate(RUN.runs[5].hybrid));
  assert.deepEqual(summary[5].byType.structural.ast, aggregate([RUN.runs[5].ast[1]]));
  assert.deepEqual(summary[10].overall.ast, aggregate(RUN.runs[10].ast));
  assert.deepEqual(perQuestion[5].ast, RUN.runs[5].ast);
  assert.equal(meta.id, "eval-2026-10-16T11-54-48-975Z");
  assert.ok(!JSON.stringify(meta).includes("/x/dataset.json"), "no server paths in meta");
});

test("unknown and path-like ids are NOT_FOUND, never a file read", async () => {
  const e = make();
  for (const id of ["nope", "../x", "../dataset", "eval-2026-10-16T11-54-48-975Z.json", "", "..%2fdataset", "notes"]) {
    assert.equal(await code(() => e.getRun(id)), "NOT_FOUND", id);
    assert.equal(await code(() => e.getAnswerSet(id)), "NOT_FOUND", id);
  }
});

test("getDataset exposes questions without server paths", () => {
  const d = make().getDataset();
  assert.equal(d.repo, "shop");
  assert.deepEqual(Object.keys(d.questions[0]).sort(), ["evidence", "expectedFiles", "id", "question", "type"]);
  assert.ok(!JSON.stringify(d).includes(repo));
});

test("answer sets: listing and a grounded citation (repoFiles are repo-relative)", async () => {
  const e = make();
  assert.deepEqual(e.listAnswerSets(), [
    { id: "answers-cited", repo: "shop", promptVersion: "cited", model: "llama3.1:8b", count: 1 },
  ]);
  const { answers } = await e.getAnswerSet("answers-cited");
  const c = answers[0].citationCheck;
  assert.equal(c.files[0].resolved, "routes/a.js");
  assert.equal(c.files[0].grounded, true);
  assert.equal(c.invalidLineCites.length, 0);
  assert.equal(c.expectedFilesCited, 1);
});

test("a missing sourceRepoPath gives citationCheck null with REPO_NOT_FOUND", async () => {
  const missing = path.join(tmp, "dataset-missing.json");
  fs.writeFileSync(
    missing,
    JSON.stringify({ repo: "shop", sourceRepoPath: path.join(tmp, "gone"), status: "reviewed", questions: [] }),
  );
  const { answers } = await make({ datasetPath: missing }).getAnswerSet("answers-cited");
  assert.equal(answers[0].citationCheck, null);
  assert.equal(answers[0].reason, "REPO_NOT_FOUND");
});

test("getReview returns the markdown text", () => {
  assert.equal(make().getReview().text, "# Review\n");
});

test("read-only smoke over the real committed results", () => {
  const real = createEvalData({
    resultsDir: path.resolve("src/eval/results"),
    answersDir: path.resolve("src/eval/answers"),
    datasetPath: path.resolve("src/eval/dataset.json"),
    getRepoFiles: async () => [],
  });
  const runs = real.listRuns();
  assert.ok(runs.length >= 1);
  const run = real.getRun(runs[0].id);
  assert.ok(Object.keys(run.summary).length >= 1);
  assert.ok(real.getDataset().questions.length >= 1);
});
