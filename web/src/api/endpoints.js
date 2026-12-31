import { requestJson } from "./client.js";
import { getSse, postSse } from "./sse.js";

// One function per route the portal uses (docs/api.md), so components never build URLs. The /eval/* routes are
// read-only views for the Lab tab; ids go through `seg`, so a hostile id stays one (not-found) path segment.
// Path segments and query values are always encoded; the API stays the authority on what is valid.

const seg = (value) => encodeURIComponent(String(value));
const query = (params) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== null) q.set(key, String(value));
  return q.toString();
};

/** `GET /health` -> `{ ok, ollama: { up, models }, supabase: { up } }` */
export const health = (opts) => requestJson("/health", opts);

/** `GET /repos` -> `{ repos }` */
export const listRepos = (opts) => requestJson("/repos", opts);

/** `GET /repos/:tag` */
export const getRepo = (tag, opts) => requestJson(`/repos/${seg(tag)}`, opts);

/** `POST /repos`: attach a folder to an already-indexed tag. `replace` must equal the tag to overwrite. */
export const attachRepo = ({ tag, repoPath, replace }, opts) =>
  requestJson("/repos", { ...opts, method: "POST", body: { tag, repoPath, replace } });

/** `GET /repos/:tag/files` -> `{ tag, files }` */
export const listFiles = (tag, opts) => requestJson(`/repos/${seg(tag)}/files`, opts);

/** `GET /repos/:tag/file?path=&start=&end=`; without a range the whole file comes back. */
export const getFile = (tag, path, { start, end, signal } = {}) =>
  requestJson(`/repos/${seg(tag)}/file?${query({ path, start, end })}`, { signal });

/** `GET /repos/:tag/graph?symbol=` -> definitions, callers, callees */
export const graphBySymbol = (tag, symbol, opts) => requestJson(`/repos/${seg(tag)}/graph?${query({ symbol })}`, opts);

/** `GET /repos/:tag/graph?file=` -> symbolsInFile, imports, importers */
export const graphByFile = (tag, file, opts) => requestJson(`/repos/${seg(tag)}/graph?${query({ file })}`, opts);

/** `GET /ask/status` -> `{ busy, askId, tag, startedAt }` */
export const askStatus = (opts) => requestJson("/ask/status", opts);

/**
 * `POST /ask/cancel`. With an `askId` it only stops that ask; without one it stops whatever runs, so callers pass an
 * id whenever they have one. The body is always sent so the JSON content type is set.
 */
export const cancelAsk = (askId, opts) =>
  requestJson("/ask/cancel", { ...opts, method: "POST", body: askId === undefined ? {} : { askId } });

/**
 * `POST /ask`: stream an answer. Events: `retrieval`, `token`, `done`, `error`. Rejects with ApiError before the first
 * event for `409 BUSY` / `TAG_INDEXING` / `ORPHAN_JOB`, `404 UNKNOWN_TAG`, `400`.
 * @param {{ tag: string, question: string, promptVersion?: "cited" | "legacy" }} params
 * @param {{ signal?: AbortSignal, onEvent: Function, onActivity?: () => void }} opts
 */
export const startAsk = ({ tag, question, promptVersion }, opts) =>
  postSse("/ask", { tag, question, promptVersion }, opts);

/** `GET /index-jobs` -> `{ jobs }` (newest first) */
export const listJobs = (opts) => requestJson("/index-jobs", opts);

/** `GET /index-jobs/:id` -> `{ job }` */
export const getJob = (id, opts) => requestJson(`/index-jobs/${seg(id)}`, opts);

/** `POST /index-jobs` -> `{ job }` (202). `chunker` is "ast" (default) or "naive"; `replace` must equal the tag. */
export const startJob = ({ repoPath, name, chunker, replace }, opts) =>
  requestJson("/index-jobs", { ...opts, method: "POST", body: { repoPath, name, chunker, replace } });

/** `GET /index-jobs/:id/events`: events `progress`, `log`, `end`. 404 NOT_FOUND once the API has restarted. */
export const jobEvents = (id, opts) => getSse(`/index-jobs/${seg(id)}/events`, opts);

/** `DELETE /index-jobs/:id` -> `{ job, warnings }` */
export const cancelJob = (id, opts) => requestJson(`/index-jobs/${seg(id)}`, { ...opts, method: "DELETE" });

/** `GET /eval/runs` -> `{ runs: [{ id, createdAt, repo, status, ks, configs }] }` (newest first) */
export const listEvalRuns = (opts) => requestJson("/eval/runs", opts);

/** `GET /eval/runs/:id` -> `{ meta, summary, perQuestion }` */
export const getEvalRun = (id, opts) => requestJson(`/eval/runs/${seg(id)}`, opts);

/** `GET /eval/dataset` -> `{ status, repo, questions }` */
export const getEvalDataset = (opts) => requestJson("/eval/dataset", opts);

/** `GET /eval/answers` -> `{ answerSets: [{ id, repo, promptVersion, model, count }] }` */
export const listAnswerSets = (opts) => requestJson("/eval/answers", opts);

/** `GET /eval/answers/:id` -> `{ meta, answers }` (each answer carries its `citationCheck`, or null) */
export const getAnswerSet = (id, opts) => requestJson(`/eval/answers/${seg(id)}`, opts);

/** `GET /eval/review` -> `{ text }` (the manual review markdown) */
export const getEvalReview = (opts) => requestJson("/eval/review", opts);
