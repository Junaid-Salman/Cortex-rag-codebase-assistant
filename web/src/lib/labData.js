// Pure helpers for the Lab tab: ordering, formatting, deltas, marks, route parsing and the review-table lookup.
// The API already aggregates (docs/api.md "Eval data"); nothing here re-scores. No React, no fetch.

/** The four retrieval metrics in chart order, with their display names. */
export const METRICS = [
  { key: "hit", label: "Hit rate" },
  { key: "recall", label: "Recall" },
  { key: "precision", label: "Precision" },
  { key: "mrr", label: "MRR" },
];

const CONFIG_ORDER = ["naive", "ast", "graph", "hybrid"];
const TYPE_ORDER = ["semantic", "structural", "cross-file"];
const MINUS = "\u2212";

// The data lists configs as `naive, ast, hybrid, graph` (insertion order of the run file), the design shows
// `naive, ast, graph, hybrid`: sort by the known order and keep unknown names after it, in their own order.
const orderBy = (known, list, key = (x) => x) => {
  const items = [...(list ?? [])];
  const rank = (x) => (known.includes(key(x)) ? known.indexOf(key(x)) : known.length);
  return items
    .map((x, i) => [x, i])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(([x]) => x);
};

/** Configs in display order: naive, ast, graph, hybrid, then unknown ones as given. */
export const orderConfigs = (list) => orderBy(CONFIG_ORDER, list);

/** Question types in display order: semantic, structural, cross-file, then unknown ones as given. */
export const orderTypes = (list) => orderBy(TYPE_ORDER, list);

// `(0.825).toFixed(2)` is "0.82" (the double is just below .825); people expect 0.83, so nudge before rounding.
const fixed2 = (v) => (Math.round(v * 100 + 1e-9 * Math.sign(v)) / 100).toFixed(2);

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** "100%" for the hit rate, two decimals for the rest, an em dash for a missing value. */
export function formatMetric(name, value) {
  if (!isNum(value)) return "\u2014";
  return name === "hit" ? `${Math.round(value * 100)}%` : fixed2(value);
}

const signed = (diff) => {
  const text = fixed2(Math.abs(diff));
  if (Number(text) === 0) return null; // rounds to nothing: not worth a sign
  return `${diff > 0 ? "+" : MINUS}${text}`;
};

/**
 * The stat card's delta line against a baseline, from the unrounded values: "+0.16", "−0.05" or "same as naive".
 * @returns {{ text: string, tone: "success" | "danger" | "muted" }}
 */
export function delta(value, baseline, baselineName = "naive") {
  if (!isNum(value) || !isNum(baseline)) return { text: "\u2014", tone: "muted" };
  const text = signed(value - baseline);
  if (text === null) return { text: `same as ${baselineName}`, tone: "muted" };
  return { text, tone: value > baseline ? "success" : "danger" };
}

/** "+0.00" style difference to another run (Q32); zero keeps an explicit "+0.00" and a muted tone. */
export function compareDelta(main, other) {
  if (!isNum(main) || !isNum(other)) return { text: "\u2014", tone: "muted" };
  const text = signed(main - other);
  if (text === null) return { text: "+0.00", tone: "muted" };
  return { text, tone: main > other ? "success" : "danger" };
}

/** Colour of the recall dot: success for a full hit, danger for half or less, warning in between (the Figma frame only shows the ends). */
export function recallTone(value) {
  if (!isNum(value)) return "muted";
  if (value >= 1) return "success";
  return value <= 0.5 ? "danger" : "warning";
}

const RUN_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "16 Oct 2026 (reviewed)" / "(draft)" from a run's list entry; falls back to the id when the date is unreadable. */
export function runLabel(meta) {
  const date = meta?.createdAt ? new Date(meta.createdAt) : null;
  const when = date && !Number.isNaN(date.getTime()) ? RUN_DATE.format(date) : (meta?.id ?? "unknown run");
  return `${when} (${meta?.status === "reviewed" ? "reviewed" : "draft"})`;
}

/** The newest reviewed run, else the newest run, else null. */
export function defaultRun(runs) {
  const list = [...(runs ?? [])].sort((a, b) => String(b.createdAt ?? b.id).localeCompare(String(a.createdAt ?? a.id)));
  return list.find((r) => r.status === "reviewed") ?? list[0] ?? null;
}

/** Retrieved files with their 1-based rank and whether the dataset expected them. */
export function retrievedMarks(retrieved, expected) {
  const wanted = new Set(expected ?? []);
  return (retrieved ?? []).map((file, i) => ({ file, rank: i + 1, expected: wanted.has(file) }));
}

/** Question ids answered by any set, in dataset order. `sets` are `GET /eval/answers/:id` payloads. */
export function answeredQuestions(dataset, sets) {
  const answered = new Set((sets ?? []).flatMap((s) => (s?.answers ?? []).map((a) => a.id)));
  return (dataset?.questions ?? []).map((q) => q.id).filter((id) => answered.has(id));
}

/**
 * One row per question for the per-question table: the saved rows of every config joined by id, with the question
 * text and evidence from today's dataset (missing ids get `question: null`). Dataset order first, then ids that only
 * the run knows, in saved order. `perQuestion` is `perQuestion[k]` (config -> saved rows).
 * @returns {{ id: string, type: string | null, question: string | null, evidence: string | null,
 *   byConfig: Record<string, object> }[]}
 */
export function questionRows(perQuestion, questions, configs) {
  const byId = new Map();
  for (const config of configs) {
    for (const saved of perQuestion?.[config] ?? []) {
      if (!byId.has(saved.id)) byId.set(saved.id, { id: saved.id, type: saved.type ?? null, byConfig: {} });
      byId.get(saved.id).byConfig[config] = saved;
    }
  }
  const order = (questions ?? []).map((q) => q.id);
  const known = new Map((questions ?? []).map((q) => [q.id, q]));
  const rows = [...byId.values()].map((r) => {
    const q = known.get(r.id);
    return { ...r, type: r.type ?? q?.type ?? null, question: q?.question ?? null, evidence: q?.evidence ?? null };
  });
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
  return rows
    .map((r, i) => [r, i])
    .sort((a, b) => rank(a[0].id) - rank(b[0].id) || a[1] - b[1])
    .map(([r]) => r);
}

/** The ids before and after `id` in `list` (null at the ends or when `id` is not listed). */
export function neighbours(list, id) {
  const i = (list ?? []).indexOf(id);
  if (i < 0) return { prev: null, next: null };
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The check bar under a saved answer (Lab copy, fact 9): "5 files cited, all grounded · 1 line range, valid · 3 of 4
 * expected". The legacy prompt never asked for citations, so its bar is neutral and says "named". A null check means
 * the dataset's source folder is missing on this machine (attaching a repo would not help).
 * Tone: danger when a cited file does not exist, warning for other problems, success when clean.
 * @returns {{ text: string, tone: "success" | "warning" | "danger" | "muted" }}
 */
export function summarizeEvalCheck(check, promptVersion) {
  if (!check) {
    return {
      text: "Citation check unavailable: the dataset's repo folder isn't on this computer",
      tone: "muted",
    };
  }
  const files = check.files?.length ?? 0;
  const lines = check.lineCites?.length ?? 0;
  const invalid = check.invalidLineCites?.length ?? 0;
  const missing = check.nonexistentFiles?.length ?? 0;
  const ungrounded = check.ungroundedFiles?.length ?? 0;
  const unattributed = Number(check.unattributedLineCites) || 0; // a count in the saved check
  const total = check.expectedFilesTotal ?? 0;
  const found = check.expectedFilesCited ?? 0;

  if (promptVersion === "legacy") {
    const parts = [
      `${plural(files, "file", "files")} named`,
      lines === 0 ? "no line ranges" : plural(lines, "line range", "line ranges"),
    ];
    return { text: `${parts.join(", ")} · ${found} of ${total} expected files`, tone: "muted" };
  }

  const fileProblems = [];
  if (missing) fileProblems.push(`${missing} not in the repo`);
  if (ungrounded) fileProblems.push(`${ungrounded} not in the context`);
  const filePart = `${plural(files, "file", "files")} cited, ${fileProblems.length ? fileProblems.join(", ") : "all grounded"}`;

  const lineProblems = [];
  if (invalid) lineProblems.push(`${invalid} invalid`);
  if (unattributed) lineProblems.push(`${unattributed} without a file`);
  const linePart =
    lines === 0
      ? lineProblems.length
        ? lineProblems.join(", ")
        : "no line ranges"
      : `${plural(lines, "line range", "line ranges")}, ${lineProblems.length ? lineProblems.join(", ") : "valid"}`;

  const clean = fileProblems.length === 0 && lineProblems.length === 0;
  return {
    text: `${filePart} · ${linePart} · ${found} of ${total} expected`,
    tone: missing ? "danger" : clean ? "success" : "warning",
  };
}

/**
 * Which question the Answers view shows: the requested id when some set answered it, else the first answered one
 * (and `fallbackFrom` says which requested id was replaced). `list` is the answered ids in dataset order.
 * @returns {{ id: string | null, fallbackFrom: string | null }}
 */
export function resolveQuestion(list, requested) {
  if (!list?.length) return { id: null, fallbackFrom: null };
  if (requested && list.includes(requested)) return { id: requested, fallbackFrom: null };
  return { id: list[0], fallbackFrom: requested ?? null };
}

/** Split a markdown table row into trimmed cells, honouring `\|`. */
function cells(line) {
  const out = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\" && line[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (line[i] === "|") {
      out.push(cur);
      cur = "";
    } else cur += line[i];
  }
  out.push(cur);
  return out.slice(1, line.trimEnd().endsWith("|") ? -1 : undefined).map((c) => c.trim());
}

/**
 * The "Per-answer results" row for a question (Q36): `{ legacy, cited }` as the raw inline markdown of each cell, or
 * null when there is no such row (an id that appears only in prose does not count).
 */
export function reviewRowFor(reviewText, id) {
  const lines = String(reviewText ?? "").split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{1,6}\s+Per-answer results\s*$/i.test(l));
  if (start < 0) return null;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,6}\s/.test(lines[i])) break; // next section
    if (!lines[i].trimStart().startsWith("|")) continue;
    const row = cells(lines[i]);
    if (row[0] === id && row.length >= 3) return { legacy: row[1], cited: row[2] };
  }
  return null;
}

const SET_LABELS = {
  "answers-legacy": { title: "Legacy prompt", subtitle: "answers-legacy \u00b7 no citations asked" },
  "answers-cited": { title: "Cited prompt", subtitle: "answers-cited" },
  "answers-cited-postfix": { title: "Cited \u00b7 after chunker fix", subtitle: "answers-cited-postfix" },
};

const SET_ORDER = ["answers-legacy", "answers-cited", "answers-cited-postfix"];

/** Answer sets (anything with an `id`) in the label map's fixed order, unknown ids after them in their given order. */
export const orderAnswerSets = (sets) => orderBy(SET_ORDER, sets ?? [], (s) => s.id);

/** A cited chip's text in the Lab: the full repo path, with `:a-b` when it has a line range (Ask keeps basenames). */
export function chipLabel(chip) {
  if (!Number.isInteger(chip?.start)) return chip?.file ?? "";
  return `${chip.file}:${chip.end === chip.start || !Number.isInteger(chip.end) ? chip.start : `${chip.start}-${chip.end}`}`;
}

/** Column title and subtitle for an answer set (Q35): a label map for the three known ids, else a plain fallback. */
export function answerSetLabel(meta) {
  const known = SET_LABELS[meta?.id];
  if (known) return known;
  return { title: `${meta?.promptVersion ?? "unknown"} prompt`, subtitle: String(meta?.id ?? "") };
}

const same = (a, b) => Math.abs(a - b) < 1e-9;

/** True when the same config's recall differs between two runs' rows for one question (Q32). */
export function recallChanged(rowA, rowB) {
  return isNum(rowA?.recall) && isNum(rowB?.recall) && !same(rowA.recall, rowB.recall);
}

/** True when the configs of one question do not all have the same recall (the "Only where configs differ" filter, Q43). */
export function differs(rowsByConfig) {
  const values = Object.values(rowsByConfig ?? {})
    .map((r) => r?.recall)
    .filter(isNum);
  return values.some((v) => !same(v, values[0]));
}

/**
 * Parse `#/lab`, `#/lab/retrieval`, `#/lab/answers/<qid>`, `#/lab/review` (Q42). Anything unknown is the retrieval view.
 * @returns {{ view: "retrieval" | "answers" | "review", questionId: string | null }}
 */
export function parseLabRoute(hash) {
  const [, , view, qid] = String(hash ?? "")
    .split("?")[0]
    .split("/");
  if (view === "review") return { view: "review", questionId: null };
  if (view === "answers") {
    let questionId = null;
    if (qid) {
      try {
        questionId = decodeURIComponent(qid) || null;
      } catch {
        questionId = null; // a malformed escape is just "no question"
      }
    }
    return { view: "answers", questionId };
  }
  return { view: "retrieval", questionId: null };
}

/**
 * The caveat banner sentence (Figma wording) with the repo and question count filled in from the data. `unit` is what
 * one measurement is: `"run"` (retrieval: one run each, the default) or `"sample"` (answers and review: one sample per
 * answer).
 * @param {{ repo?: string, n?: number, unit?: "run" | "sample" }} [data]
 */
export function caveatText({ repo, n, unit = "run" } = {}) {
  const where = repo ? `one repo (${repo})` : "one repo";
  const what = Number.isFinite(n) && n > 0 ? `${n} hand-checked questions` : "hand-checked questions";
  return `Measured on ${where}, ${what}, ${unit === "sample" ? "one sample per answer" : "one run each"} \u2014 read differences as signals, not proof.`;
}

/** Normalise a k for object lookups (`summary` / `perQuestion` keys are strings; `meta.ks` are numbers). */
export const kKey = (k) => String(k);
