import fs from "node:fs";
import path from "node:path";
import { aggregate } from "../eval/metrics.js";
import { analyzeAnswer } from "../eval/citationCheck.js";
import { ApiError } from "./errors.js";

const notFound = (what) => new ApiError(404, "NOT_FOUND", `No such ${what}.`);

/**
 * Read-only views over the committed eval data for the Lab tab:
 * `src/eval/results/*.json`, `src/eval/dataset.json`, `src/eval/answers/*.json`
 * and `review.md`. Nothing here writes, runs an eval or generates answers.
 * Ids are never joined into a path: they must equal a name from a directory
 * listing, so `../x` can only ever be "not found".
 *
 * @param {object} opts
 * @param {string} opts.resultsDir
 * @param {string} opts.answersDir
 * @param {string} opts.datasetPath
 * @param {(root: string) => Promise<string[]>} opts.getRepoFiles repo-relative paths of a repo root (cached by the caller)
 */
export function createEvalData({ resultsDir, answersDir, datasetPath, getRepoFiles }) {
  const cache = new Map(); // file -> { mtimeMs, data }

  /** Parse a JSON file once per mtime. */
  function readJson(file) {
    const { mtimeMs } = fs.statSync(file);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) return hit.data;
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    cache.set(file, { mtimeMs, data });
    return data;
  }

  /** Names like `eval-2026-10-16T11-54-48-975Z.json` -> ids without the extension. */
  function ids(dir, prefix) {
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch {
      return [];
    }
    return names
      .filter((n) => n.startsWith(prefix) && n.endsWith(".json"))
      .map((n) => n.slice(0, -".json".length))
      .sort();
  }

  /** The id must match a listed name exactly; the path is built from the listing, not the input. */
  function resolve(dir, prefix, id) {
    const found = ids(dir, prefix).find((x) => x === id);
    if (!found) throw notFound("item");
    return path.join(dir, `${found}.json`);
  }

  const createdAt = (id) => {
    const m = /^eval-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/.exec(id);
    return m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z` : null;
  };

  const metaOf = (id, run) => ({
    id,
    createdAt: createdAt(id),
    repo: run.repo ?? null,
    status: run.status ?? null,
    ks: run.ks ?? [],
    configs: Object.keys(run.runs?.[run.ks?.[0]] ?? {}),
  });

  return {
    listRuns() {
      return ids(resultsDir, "eval-")
        .map((id) => metaOf(id, readJson(path.join(resultsDir, `${id}.json`))))
        .reverse(); // newest first
    },

    /**
     * `summary[k].overall[config]` and `summary[k].byType[type][config]` are
     * `aggregate()` outputs; `perQuestion` is the saved `runs[k][config][]`
     * rows (`retrieved`, `expected`, `hit`, `recall`, `precision`, `rr`).
     */
    getRun(id) {
      const run = readJson(resolve(resultsDir, "eval-", id));
      const summary = {};
      for (const [k, configs] of Object.entries(run.runs ?? {})) {
        const overall = {};
        const byType = {};
        for (const [config, rows] of Object.entries(configs)) {
          overall[config] = aggregate(rows);
          const types = [...new Set(rows.map((r) => r.type))];
          for (const type of types) {
            byType[type] ??= {};
            byType[type][config] = aggregate(rows.filter((r) => r.type === type));
          }
        }
        summary[k] = { overall, byType };
      }
      return { meta: metaOf(id, run), summary, perQuestion: run.runs ?? {} };
    },

    getDataset() {
      const d = readJson(datasetPath);
      return {
        status: d.status,
        repo: d.repo,
        questions: d.questions.map(({ id, type, question, expectedFiles, evidence }) => ({
          id,
          type,
          question,
          expectedFiles,
          evidence,
        })),
      };
    },

    listAnswerSets() {
      return ids(answersDir, "answers-").map((id) => {
        const a = readJson(path.join(answersDir, `${id}.json`));
        return { id, repo: a.repo, promptVersion: a.promptVersion, model: a.model, count: a.answers?.length ?? 0 };
      });
    },

    /** Saved answers, each with the deterministic citation check against the dataset's repo. */
    async getAnswerSet(id) {
      const saved = readJson(resolve(answersDir, "answers-", id));
      const root = readJson(datasetPath).sourceRepoPath;
      let repoFiles = null;
      if (root && fs.existsSync(root)) repoFiles = await getRepoFiles(root); // repo-relative, as analyzeAnswer expects
      const answers = saved.answers.map((a) => ({
        ...a,
        citationCheck: repoFiles
          ? analyzeAnswer({ answer: a.answer, context: a.context, repoFiles, expectedFiles: a.expectedFiles })
          : null,
        ...(repoFiles ? {} : { reason: "REPO_NOT_FOUND" }),
      }));
      return {
        meta: { id, repo: saved.repo, promptVersion: saved.promptVersion, model: saved.model, count: answers.length },
        answers,
      };
    },

    getReview() {
      const file = path.join(answersDir, "review.md");
      if (!fs.existsSync(file)) throw notFound("review");
      return { text: fs.readFileSync(file, "utf8") };
    },
  };
}
