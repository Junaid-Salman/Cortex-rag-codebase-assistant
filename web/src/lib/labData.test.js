// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import {
  answerSetLabel,
  answeredQuestions,
  caveatText,
  compareDelta,
  defaultRun,
  delta,
  differs,
  formatMetric,
  kKey,
  neighbours,
  orderAnswerSets,
  chipLabel,
  resolveQuestion,
  orderConfigs,
  orderTypes,
  questionRows,
  parseLabRoute,
  recallChanged,
  recallTone,
  retrievedMarks,
  reviewRowFor,
  runLabel,
  summarizeEvalCheck,
} from "./labData.js";

test("configs and types are ordered by the known order; unknown names follow in their own order", () => {
  assert.deepEqual(orderConfigs(["naive", "ast", "hybrid", "graph"]), ["naive", "ast", "graph", "hybrid"]);
  assert.deepEqual(orderConfigs(["zeta", "hybrid", "alpha", "naive"]), ["naive", "hybrid", "zeta", "alpha"]);
  assert.deepEqual(orderTypes(["cross-file", "weird", "semantic", "structural"]), [
    "semantic",
    "structural",
    "cross-file",
    "weird",
  ]);
  assert.deepEqual(orderConfigs(undefined), []);
});

test("formatMetric: hit as a percent, others with two decimals, a dash when missing", () => {
  assert.equal(formatMetric("hit", 1), "100%");
  assert.equal(formatMetric("hit", 0.8), "80%");
  assert.equal(formatMetric("recall", 0.9875), "0.99");
  assert.equal(formatMetric("recall", 0.825), "0.83", "half rounds up despite the double being just below .825");
  assert.equal(formatMetric("mrr", 0.9), "0.90");
  assert.equal(formatMetric("precision", undefined), "\u2014");
  assert.equal(formatMetric("recall", NaN), "\u2014");
});

test("delta uses the real k=5 numbers (fact 2): +0.16 / same as naive / \u22120.05 / +0.04", () => {
  assert.deepEqual(delta(0.9875, 0.825), { text: "+0.16", tone: "success" });
  assert.deepEqual(delta(1, 1), { text: "same as naive", tone: "muted" });
  assert.deepEqual(delta(0.9, 0.95), { text: "\u22120.05", tone: "danger" });
  assert.deepEqual(delta(0.434, 0.398), { text: "+0.04", tone: "success" });
  assert.deepEqual(delta(0.501, 0.5), { text: "same as naive", tone: "muted" }, "rounds to nothing");
  assert.deepEqual(delta(undefined, 0.5), { text: "\u2014", tone: "muted" });
});

test("compareDelta keeps an explicit +0.00 for no change", () => {
  assert.deepEqual(compareDelta(0.9, 0.93), { text: "\u22120.03", tone: "danger" });
  assert.deepEqual(compareDelta(0.93, 0.9), { text: "+0.03", tone: "success" });
  assert.deepEqual(compareDelta(0.5, 0.5), { text: "+0.00", tone: "muted" });
  assert.deepEqual(compareDelta(0.5, null), { text: "\u2014", tone: "muted" });
});

test("recallTone: success at 1, danger at half or less, warning between, muted when missing", () => {
  assert.equal(recallTone(1), "success");
  assert.equal(recallTone(0.5), "danger");
  assert.equal(recallTone(0), "danger");
  assert.equal(recallTone(0.75), "warning");
  assert.equal(recallTone(null), "muted");
});

test("runLabel marks draft vs reviewed; defaultRun is the newest reviewed run", () => {
  const runs = [
    { id: "c", createdAt: "2026-10-17T10:00:00.000Z", status: "draft" },
    { id: "b", createdAt: "2026-10-16T11:54:48.975Z", status: "reviewed" },
    { id: "a", createdAt: "2026-10-15T16:13:49.031Z", status: "reviewed" },
  ];
  assert.equal(runLabel(runs[1]), "16 Oct 2026 (reviewed)");
  assert.equal(runLabel(runs[0]), "17 Oct 2026 (draft)");
  assert.equal(runLabel({ id: "x", createdAt: null, status: "reviewed" }), "x (reviewed)");
  assert.equal(defaultRun(runs).id, "b");
  assert.equal(defaultRun([runs[0]]).id, "c", "no reviewed run: the newest");
  assert.equal(defaultRun([]), null);
});

test("retrievedMarks ranks every retrieved file (there can be more than k) and flags expected ones", () => {
  assert.deepEqual(retrievedMarks(["a.js", "b.js", "c.js"], ["b.js", "z.js"]), [
    { file: "a.js", rank: 1, expected: false },
    { file: "b.js", rank: 2, expected: true },
    { file: "c.js", rank: 3, expected: false },
  ]);
  assert.deepEqual(retrievedMarks(undefined, undefined), []);
});

test("answeredQuestions follows dataset order; neighbours stop at the ends", () => {
  const dataset = { questions: ["s01", "s02", "t01", "c01"].map((id) => ({ id })) };
  const sets = [{ answers: [{ id: "c01" }, { id: "s02" }] }, { answers: [{ id: "c01" }] }];
  const list = answeredQuestions(dataset, sets);
  assert.deepEqual(list, ["s02", "c01"]);
  assert.deepEqual(neighbours(list, "s02"), { prev: null, next: "c01" });
  assert.deepEqual(neighbours(list, "c01"), { prev: "s02", next: null });
  assert.deepEqual(neighbours(list, "zz"), { prev: null, next: null });
});

const CHECK = (over = {}) => ({
  files: [{}, {}, {}, {}, {}],
  nonexistentFiles: [],
  ungroundedFiles: [],
  lineCites: [{}],
  invalidLineCites: [],
  unattributedLineCites: 0,
  expectedFilesCited: 3,
  expectedFilesTotal: 4,
  ...over,
});

test("summarizeEvalCheck: the cited prompt (fact 9 copy), problems, legacy and a null check", () => {
  assert.deepEqual(summarizeEvalCheck(CHECK(), "cited"), {
    text: "5 files cited, all grounded \u00b7 1 line range, valid \u00b7 3 of 4 expected",
    tone: "success",
  });
  assert.equal(
    summarizeEvalCheck(CHECK({ files: [{}, {}, {}], lineCites: [{}, {}], expectedFilesCited: 3 }), "cited").text,
    "3 files cited, all grounded \u00b7 2 line ranges, valid \u00b7 3 of 4 expected",
  );
  const bad = summarizeEvalCheck(
    CHECK({
      nonexistentFiles: ["x.js"],
      ungroundedFiles: ["y.js", "z.js"],
      invalidLineCites: [{}],
      unattributedLineCites: 1,
    }),
    "cited",
  );
  assert.equal(bad.tone, "danger", "a cited file that does not exist");
  assert.equal(summarizeEvalCheck(CHECK({ ungroundedFiles: ["y.js"] }), "cited").tone, "warning");
  assert.equal(summarizeEvalCheck(CHECK({ invalidLineCites: [{}] }), "cited").tone, "warning");
  assert.match(bad.text, /1 not in the repo, 2 not in the context/);
  assert.match(bad.text, /1 line range, 1 invalid, 1 without a file/);
  assert.deepEqual(summarizeEvalCheck(CHECK({ files: [{}, {}, {}], lineCites: [], expectedFilesCited: 2 }), "legacy"), {
    text: "3 files named, no line ranges \u00b7 2 of 4 expected files",
    tone: "muted",
  });
  assert.equal(
    summarizeEvalCheck(CHECK({ files: [{}], lineCites: [] }), "cited").text.includes("no line ranges"),
    true,
  );
  const none = summarizeEvalCheck(null, "cited");
  assert.equal(none.tone, "muted");
  assert.match(none.text, /repo folder isn't on this computer/);
});

const REVIEW = [
  "# Review",
  "c02 is mentioned here in prose only.",
  "",
  "## Per-answer results",
  "",
  "| id | legacy defects | cited defects |",
  "|---|---|---|",
  '| s02 | **WL**: says `jwt.verify` is at "line 10" | none |',
  "| c01 | **OQ**, **SP**: `a \\| b` pipe | **OQ**, **SP** x3 |",
  "",
  "## Summary",
  "| t01 | not | a row of this table |",
].join("\n");

test("reviewRowFor returns the legacy and cited cells; a missing id, a prose-only id and another section give null", () => {
  assert.deepEqual(reviewRowFor(REVIEW, "s02"), {
    legacy: '**WL**: says `jwt.verify` is at "line 10"',
    cited: "none",
  });
  assert.deepEqual(reviewRowFor(REVIEW, "c01"), { legacy: "**OQ**, **SP**: `a | b` pipe", cited: "**OQ**, **SP** x3" });
  assert.equal(reviewRowFor(REVIEW, "zz"), null);
  assert.equal(reviewRowFor(REVIEW, "c02"), null);
  assert.equal(reviewRowFor(REVIEW, "t01"), null);
  assert.equal(reviewRowFor("no table here", "s02"), null);
  assert.equal(reviewRowFor(undefined, "s02"), null);
});

test("answerSetLabel: the label map for the three known ids, a fallback for others", () => {
  assert.deepEqual(answerSetLabel({ id: "answers-legacy", promptVersion: "legacy" }), {
    title: "Legacy prompt",
    subtitle: "answers-legacy \u00b7 no citations asked",
  });
  assert.equal(answerSetLabel({ id: "answers-cited", promptVersion: "cited" }).title, "Cited prompt");
  assert.equal(
    answerSetLabel({ id: "answers-cited-postfix", promptVersion: "cited" }).title,
    "Cited \u00b7 after chunker fix",
  );
  assert.deepEqual(answerSetLabel({ id: "answers-new", promptVersion: "cited" }), {
    title: "cited prompt",
    subtitle: "answers-new",
  });
});

test("recallChanged and differs", () => {
  assert.equal(recallChanged({ recall: 0.5 }, { recall: 1 }), true);
  assert.equal(recallChanged({ recall: 0.5 }, { recall: 0.5 }), false);
  assert.equal(recallChanged({ recall: 0.5 }, undefined), false);
  assert.equal(differs({ naive: { recall: 1 }, ast: { recall: 1 }, hybrid: { recall: 1 } }), false);
  assert.equal(differs({ naive: { recall: 0.5 }, ast: { recall: 1 } }), true);
  assert.equal(differs({ naive: { recall: 1 }, graph: undefined }), false, "a config with no row is ignored");
  assert.equal(differs(undefined), false);
});

test("parseLabRoute covers the four deep URLs and falls back to retrieval", () => {
  assert.deepEqual(parseLabRoute("#/lab"), { view: "retrieval", questionId: null });
  assert.deepEqual(parseLabRoute("#/lab/retrieval"), { view: "retrieval", questionId: null });
  assert.deepEqual(parseLabRoute("#/lab/answers/c01"), { view: "answers", questionId: "c01" });
  assert.deepEqual(parseLabRoute("#/lab/answers"), { view: "answers", questionId: null });
  assert.deepEqual(parseLabRoute("#/lab/answers/c01?x=1"), { view: "answers", questionId: "c01" });
  assert.deepEqual(parseLabRoute("#/lab/answers/%E0%A4%A"), { view: "answers", questionId: null });
  assert.deepEqual(parseLabRoute("#/lab/review"), { view: "review", questionId: null });
  assert.deepEqual(parseLabRoute("#/lab/nope"), { view: "retrieval", questionId: null });
  assert.deepEqual(parseLabRoute(undefined), { view: "retrieval", questionId: null });
});

test("caveatText fills the repo and question count, and degrades without them; kKey is a string", () => {
  assert.equal(
    caveatText({ repo: "social-network", n: 20 }),
    "Measured on one repo (social-network), 20 hand-checked questions, one run each \u2014 read differences as signals, not proof.",
  );
  assert.match(caveatText({}), /^Measured on one repo, hand-checked questions, one run each/);
  assert.equal(kKey(5), "5");
});

test("caveatText with unit sample says one sample per answer; the default stays one run each", () => {
  assert.equal(
    caveatText({ repo: "social-network", n: 20, unit: "sample" }),
    "Measured on one repo (social-network), 20 hand-checked questions, one sample per answer \u2014 read differences as signals, not proof.",
  );
  assert.match(caveatText({ unit: "sample" }), /^Measured on one repo, hand-checked questions, one sample per answer/);
  assert.equal(caveatText({ repo: "r", n: 3, unit: "run" }), caveatText({ repo: "r", n: 3 }));
});

test("questionRows joins the configs by id, takes text and evidence from the dataset and keeps dataset order", () => {
  const perQuestion = {
    naive: [
      { id: "z9", type: "semantic", expected: [], retrieved: [], recall: 1 },
      { id: "c01", type: "cross-file", expected: ["a.js"], retrieved: [], recall: 0 },
      { id: "s01", type: "semantic", expected: ["b.js"], retrieved: ["b.js"], recall: 1 },
    ],
    hybrid: [{ id: "s01", type: "semantic", expected: ["b.js"], retrieved: ["b.js"], recall: 1 }],
  };
  const questions = [
    { id: "s01", type: "semantic", question: "Q s01", evidence: "E s01" },
    { id: "c01", type: "cross-file", question: "Q c01", evidence: "E c01" },
  ];
  const rows = questionRows(perQuestion, questions, ["naive", "hybrid"]);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["s01", "c01", "z9"],
  );
  assert.equal(rows[0].question, "Q s01");
  assert.equal(rows[0].evidence, "E s01");
  assert.deepEqual(Object.keys(rows[0].byConfig), ["naive", "hybrid"]);
  assert.deepEqual(Object.keys(rows[1].byConfig), ["naive"]);
  assert.equal(rows[2].question, null, "not in today's dataset");
  assert.deepEqual(questionRows(undefined, undefined, ["naive"]), []);
});

test("resolveQuestion keeps an answered id and falls back to the first answered one, naming what it replaced", () => {
  const list = ["s02", "c01"];
  assert.deepEqual(resolveQuestion(list, "c01"), { id: "c01", fallbackFrom: null });
  assert.deepEqual(resolveQuestion(list, "s01"), { id: "s02", fallbackFrom: "s01" });
  assert.deepEqual(resolveQuestion(list, null), { id: "s02", fallbackFrom: null });
  assert.deepEqual(resolveQuestion([], "c01"), { id: null, fallbackFrom: null });
});

test("orderAnswerSets uses the label map's order, with unknown sets after it in their given order", () => {
  const sets = ["answers-cited-postfix", "answers-zeta", "answers-cited", "answers-alpha", "answers-legacy"].map(
    (id) => ({ id }),
  );
  assert.deepEqual(
    orderAnswerSets(sets).map((s) => s.id),
    ["answers-legacy", "answers-cited", "answers-cited-postfix", "answers-zeta", "answers-alpha"],
  );
  assert.deepEqual(orderAnswerSets(undefined), []);
});

test("chipLabel is the full repo path, with the line range when there is one", () => {
  assert.equal(
    chipLabel({ file: "controller/postController.js", start: 21, end: 41 }),
    "controller/postController.js:21-41",
  );
  assert.equal(
    chipLabel({ file: "controller/postController.js", start: 21, end: 21 }),
    "controller/postController.js:21",
  );
  assert.equal(chipLabel({ file: "routes/postRoutes.js", start: null, end: null }), "routes/postRoutes.js");
});
