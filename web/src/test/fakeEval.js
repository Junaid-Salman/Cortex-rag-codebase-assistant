// Small inline-shaped fixtures for the Lab tests (docs/api.md "Eval data"): the real k=5 numbers for the newest run,
// a slightly different older run, and helpers to build run payloads. Not copies of the committed result files.

export const RUN_LIST = [
  { id: "eval-2026-10-16T11-54-48-975Z", createdAt: "2026-10-16T11:54:48.975Z", repo: "social-network", status: "reviewed", ks: [5, 10], configs: ["naive", "ast", "hybrid", "graph"] },
  { id: "eval-2026-10-15T16-13-49-031Z", createdAt: "2026-10-15T16:13:49.031Z", repo: "social-network", status: "reviewed", ks: [5, 10], configs: ["naive", "ast", "hybrid", "graph"] },
]; // prettier-ignore

export const QUESTIONS = [
  { id: "s01", type: "semantic", question: "How is a user logged in?", expectedFiles: ["auth.js"], evidence: "Login lives in auth.js." },
  { id: "s02", type: "semantic", question: "Where are posts created?", expectedFiles: ["posts.js"], evidence: "createPost is in posts.js." },
  { id: "t02", type: "structural", question: "Who calls protect?", expectedFiles: ["routes/a.js", "routes/files.js"], evidence: "protect is called from two routers." },
  { id: "c01", type: "cross-file", question: "Trace post creation.", expectedFiles: ["posts.js", "auth.js"], evidence: "Spans the router and the controller." },
]; // prettier-ignore
export const DATASET = { status: "reviewed", repo: "social-network", questions: QUESTIONS };

const files12 = Array.from({ length: 12 }, (_, i) => `graph/f${i + 1}.js`);

/** Saved `perQuestion[k][config]` rows: s02 is identical across configs, the others differ; graph lists 12 files on t02. */
function perQuestionRows({ t02Hybrid }) {
  const r = (id, type, expected, retrieved, recall) => ({ id, type, retrieved, expected, hit: recall > 0 ? 1 : 0, recall, precision: 0.5, rr: 1 });
  const same = () => r("s02", "semantic", ["posts.js"], ["posts.js"], 1);
  return {
    naive: [r("s01", "semantic", ["auth.js"], ["auth.js", "x.js"], 1), same(), r("t02", "structural", ["routes/a.js", "routes/files.js"], ["routes/a.js", "y.js"], 0.5), r("c01", "cross-file", ["posts.js", "auth.js"], ["x.js"], 0)],
    ast: [r("s01", "semantic", ["auth.js"], ["auth.js"], 1), same(), r("t02", "structural", ["routes/a.js", "routes/files.js"], ["routes/a.js"], 0.5), r("c01", "cross-file", ["posts.js", "auth.js"], ["posts.js"], 0.5)],
    graph: [r("s01", "semantic", ["auth.js"], [], 0), same(), r("t02", "structural", ["routes/a.js", "routes/files.js"], files12, 0), r("c01", "cross-file", ["posts.js", "auth.js"], ["posts.js"], 0.5)],
    hybrid: [r("s01", "semantic", ["auth.js"], ["auth.js"], 1), same(), r("t02", "structural", ["routes/a.js", "routes/files.js"], ["routes/a.js", "routes/files.js"], t02Hybrid), r("c01", "cross-file", ["posts.js", "auth.js"], ["posts.js", "auth.js"], 1)],
  };
} // prettier-ignore

const row = (n, hit, recall, precision, mrr) => ({ n, hit, recall, precision, mrr });

/** `GET /eval/runs/:id` payload. `tweak` shifts every recall (to make a compare run differ). */
export function runPayload(
  id,
  { tweak = 0, t02Hybrid = 1, ks = [5, 10], status = "reviewed", configs = ["naive", "ast", "hybrid", "graph"] } = {},
) {
  const k5 = {
    naive: row(20, 1, 0.825, 0.398, 0.95),
    ast: row(20, 1, 0.8, 0.38, 0.9375),
    graph: row(20, 0.8, 0.76, 0.5, 0.8),
    hybrid: row(20, 1, 0.9875 + tweak, 0.434, 0.9),
  };
  const k10 = {
    naive: row(20, 1, 0.86, 0.3, 0.95),
    ast: row(20, 1, 0.87, 0.3, 0.9375),
    graph: row(20, 0.8, 0.76, 0.5, 0.8),
    hybrid: row(20, 1, 0.99, 0.3, 0.9),
  };
  const pick = (all) => Object.fromEntries(configs.map((c) => [c, all[c]]));
  const byType = (all) => ({
    semantic: Object.fromEntries(configs.map((c) => [c, { ...all[c], n: 8, recall: all[c].recall - 0.1 }])),
    structural: Object.fromEntries(configs.map((c) => [c, { ...all[c], n: 8 }])),
    "cross-file": Object.fromEntries(
      configs.map((c) => [c, { ...all[c], n: 4, recall: Math.max(all[c].recall - 0.3, 0) }]),
    ),
  });
  const summary = { 5: { overall: pick(k5), byType: byType(k5) }, 10: { overall: pick(k10), byType: byType(k10) } };
  for (const k of Object.keys(summary)) if (!ks.includes(Number(k))) delete summary[k];
  return {
    meta: { id, createdAt: id.slice(5, 15) + "T00:00:00.000Z", repo: "social-network", status, ks, configs },
    summary,
    perQuestion: Object.fromEntries(
      ks.map((k) => [
        String(k),
        Object.fromEntries(Object.entries(perQuestionRows({ t02Hybrid })).filter(([c]) => configs.includes(c))),
      ]),
    ),
  };
}

export const ANSWER_LIST = [
  { id: "answers-cited", repo: "social-network", promptVersion: "cited", model: "llama3.1:8b", count: 3 },
  { id: "answers-cited-postfix", repo: "social-network", promptVersion: "cited", model: "llama3.1:8b", count: 1 },
  { id: "answers-legacy", repo: "social-network", promptVersion: "legacy", model: "llama3.1:8b", count: 2 },
];

const check = (over = {}) => ({
  files: [{ token: "posts.js", resolved: "posts.js", grounded: true }],
  nonexistentFiles: [],
  ungroundedFiles: [],
  lineCites: [{ file: "posts.js", a: 3, b: 18, valid: true }],
  invalidLineCites: [],
  unattributedLineCites: 0,
  expectedFilesCited: 1,
  expectedFilesTotal: 2,
  ...over,
});

const ctx = [
  { source: "posts.js", startLine: 3, endLine: 18, files: null, text: "const createPost = () => {};" },
  { source: "routes/a.js", startLine: null, endLine: null, files: ["routes/a.js", "routes/b.js"], text: "graph doc" },
];

/** `GET /eval/answers/:id`. `over` replaces whole answers by question id. */
export function answerSetPayload(id, over = {}) {
  const meta = ANSWER_LIST.find((s) => s.id === id);
  const q = (qid, type, expectedFiles, text, seconds, citationCheck) => ({
    id: qid, type, question: QUESTIONS.find((x) => x.id === qid).question, expectedFiles, seconds, answer: text, context: ctx, citationCheck,
  }); // prettier-ignore
  const legacy = id === "answers-legacy";
  const mk = (qid, type, exp) =>
    q(qid, type, exp, `Answer to ${qid} from ${id}.`, 100, legacy ? check({ lineCites: [] }) : check());
  const all = {
    "answers-legacy": [mk("s02", "semantic", ["posts.js"]), mk("c01", "cross-file", ["posts.js", "auth.js"])],
    "answers-cited": [mk("s02", "semantic", ["posts.js"]), mk("t02", "structural", ["routes/a.js", "routes/files.js"]), mk("c01", "cross-file", ["posts.js", "auth.js"])],
    "answers-cited-postfix": [mk("c01", "cross-file", ["posts.js", "auth.js"])],
  }[id]; // prettier-ignore
  return { meta, answers: all.map((a) => over[a.id] ?? a) };
}

/** A small review.md: headings, bold defect codes, inline code, a per-answer table and a table-like row elsewhere. */
export const REVIEW_TEXT = [
  "# Answer review",
  "",
  "Manual review of **10** answers. Caveat: one repo, one sample.",
  "",
  "- **legacy** — the original prompt",
  "- **cited** — the new prompt with `File: path` headers",
  "",
  "## Per-answer results",
  "",
  "| id | legacy defects | cited defects |",
  "|---|---|---|",
  '| s02 | **WL**: says `jwt.verify` is at "line 10" | none |',
  "| c01 | **OQ**, **SP**: never retrieved | **OQ**, **SP** x3 |",
  "",
  "## Notes",
  "",
  "<img src=x onerror=alert(1)> and <script>window.hacked=1</script> stay text.",
].join("\n");
