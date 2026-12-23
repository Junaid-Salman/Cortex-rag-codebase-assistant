import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { loadRepo } from "../ingest/loadRepo.js";
import { neighbours } from "../graph/graphQueries.js";
import { withRetry } from "../lib/withRetry.js";
import { isTransientSupabaseError } from "../lib/supabaseErrors.js";
import { PROMPT_VERSIONS } from "../chain/prompts.js";
import { serializeContext } from "../chain/sources.js";
import { distinctFiles } from "../eval/metrics.js";
import { analyzeAnswer } from "../eval/citationCheck.js";
import { ApiError } from "./errors.js";
import { openSse, readJson, sendError, sendJson, toErrorBody } from "./http.js";
import {
  checkHostAndOrigin,
  defaultAllowedOrigins,
  deriveTag,
  isProtectedTag,
  resolveRepoFile,
  validateRepoPath,
  validateTag,
} from "./guards.js";

const MAX_FILE_BYTES = 1024 * 1024;
const MODELS = ["llama3.1:8b", "nomic-embed-text"];
const LANGUAGES = {
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".ts": "typescript",
  ".tsx": "tsx",
  ".py": "python",
  ".java": "java",
  ".go": "go",
  ".rb": "ruby",
  ".php": "php",
  ".c": "c",
  ".cpp": "cpp",
  ".h": "c",
  ".hpp": "cpp",
};

/**
 * Default `listRepoFiles`: repo-relative paths of the files `loadRepo` would
 * index (as `src/eval/checkCitations.js` maps them).
 */
export async function defaultListRepoFiles(root) {
  return (await loadRepo(root)).map((f) => path.relative(root, f));
}

/**
 * Cache of repo file lists per root. `loadRepo` walks the tree synchronously on
 * the event loop, so results are kept for `ttlMs` and dropped early when the
 * root directory's mtime changes.
 */
export function createRepoFileCache({
  listRepoFiles = defaultListRepoFiles,
  ttlMs = 30_000,
  now = Date.now,
  mtimeOf = (root) => fs.statSync(root).mtimeMs,
} = {}) {
  const cache = new Map();
  return async function getRepoFiles(root) {
    const mtime = mtimeOf(root);
    const hit = cache.get(root);
    if (hit && hit.mtime === mtime && now() - hit.at < ttlMs) return hit.files;
    const files = await listRepoFiles(root);
    cache.set(root, { at: now(), mtime, files });
    return files;
  };
}

/** Tag a failure with the phase that threw, so `classifyError` can pick Ollama vs Supabase. */
async function inPhase(phase, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err && typeof err === "object" && !(err instanceof ApiError) && !err.apiPhase) err.apiPhase = phase;
    throw err;
  }
}

/**
 * Build the request handler. Everything external is injected so tests need no
 * network, Ollama or Supabase.
 *
 * @param {object} deps
 * @param {{ list(): object[], get(tag: string): object|null, upsert(tag: string, patch: object): object }} deps.registry
 * @param {{ activeJobFor?(tag: string): object|null, isTagReserved?(tag: string): boolean }} [deps.jobs]
 * @param {{ repo?: string }} [deps.dataset]
 * @param {(tag: string) => Promise<{ chunks: number, graphRows: number }>} deps.countRows
 * @param {(tag: string) => Promise<object[]>} deps.loadGraphRows
 * @param {() => Promise<{ up: boolean, models?: Record<string, boolean> }>} deps.probeOllama
 * @param {() => Promise<{ up: boolean }>} deps.probeSupabase
 * @param {(tag: string, n: number) => Promise<string[]>} deps.sampleChunkSources distinct `metadata.source` values
 * @param {(question: string, tag: string) => Promise<{ docs: object[], sources: object[] }>} deps.retrieveWithBreakdown
 * @param {(opts: object) => AsyncIterable<string>} deps.streamAnswer
 * @param {(opts: { signal: AbortSignal }) => object} deps.createAskModel per-ask model bound to the signal
 * @param {number} [deps.heartbeatMs] SSE heartbeat interval (default 15000)
 * @param {(root: string) => Promise<string[]>} [deps.getRepoFiles] shared cached lister (overrides `listRepoFiles`)
 * @param {object} [deps.evalData] `createEvalData(...)`; the eval routes answer 501 without it
 * @param {(root: string) => Promise<string[]>} [deps.listRepoFiles]
 * @param {() => number} deps.getPort read per request, so tests can bind `:0` first
 * @param {string[]} [deps.allowedOrigins]
 * @param {string[]} [deps.allowRoots] `CORTEX_REPO_ROOTS`
 * @param {string[]} [deps.secrets] values scrubbed from every outgoing message
 * @param {() => number} [deps.now]
 * @param {{ attempts?: number, delayMs?: number, sleep?: (ms: number) => Promise<void> }} [deps.retry]
 * @param {(...a: unknown[]) => void} [deps.log]
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void}
 */
export function createApp(deps) {
  const {
    registry,
    jobs = {},
    dataset = null,
    getPort,
    secrets = [],
    now = Date.now,
    retry = {},
    log = console.error,
    allowRoots = [],
  } = deps;
  // Default origins depend on the port, which tests only know after listen().
  const getAllowedOrigins = () => deps.allowedOrigins ?? defaultAllowedOrigins(getPort());
  const getRepoFiles = deps.getRepoFiles ?? createRepoFileCache({ listRepoFiles: deps.listRepoFiles, now });

  // Supabase reads are retried on the transient PGRST303 clock-skew rejection.
  const supabase = (fn) =>
    inPhase("supabase", () => withRetry(fn, { delayMs: 2000, ...retry, shouldRetry: isTransientSupabaseError }));
  const countRows = (tag) => supabase(() => deps.countRows(tag));

  /** Registered entry with a repo root, or the right error. */
  async function requireRoot(tag) {
    validateTag(tag);
    const entry = registry.get(tag);
    if (entry?.repoPath) return entry;
    if (!entry) {
      const { chunks } = await countRows(tag);
      if (chunks === 0) throw new ApiError(404, "UNKNOWN_TAG", `No index named "${tag}".`);
    }
    throw new ApiError(409, "NO_REPO_ROOT", `No repo folder is registered for "${tag}".`, {
      hint: "Register one with POST /api/v1/repos { tag, repoPath }.",
      details: { tag },
    });
  }

  function describe(entry, counts) {
    const warnings = [];
    if (entry.orphan) warnings.push("ORPHAN_JOB");
    if (entry.state === "partial") warnings.push("PARTIAL_INDEX");
    if (!counts) warnings.push("COUNTS_UNAVAILABLE");
    return {
      tag: entry.tag,
      registered: true,
      name: entry.name,
      chunker: entry.chunker,
      repoPath: entry.repoPath,
      state: entry.state,
      indexedAt: entry.indexedAt,
      attached: entry.attached,
      chunks: counts?.chunks ?? null,
      graphRows: counts?.graphRows ?? null,
      hasNaive: entry.chunker === "naive" ? false : registry.get(`${entry.tag}-naive`) !== null,
      activeJob: jobs.activeJobFor?.(entry.tag) ?? null,
      protected: isProtectedTag(entry.tag, dataset),
      warnings,
    };
  }

  const routes = [];
  const route = (method, pattern, handler) =>
    routes.push({ method, parts: pattern.split("/").filter(Boolean), handler });

  route("GET", "/api/v1/health", async () => {
    const [ollama, sb] = await Promise.all([
      Promise.resolve()
        .then(() => deps.probeOllama())
        .catch(() => ({ up: false })),
      Promise.resolve()
        .then(() => deps.probeSupabase())
        .catch(() => ({ up: false })),
    ]);
    const models = Object.fromEntries(MODELS.map((m) => [m, Boolean(ollama.models?.[m])]));
    return {
      status: 200,
      body: {
        ok: Boolean(ollama.up && sb.up),
        ollama: { up: Boolean(ollama.up), models },
        supabase: { up: Boolean(sb.up) },
      },
    };
  });

  route("GET", "/api/v1/repos", async () => {
    const out = [];
    for (const entry of registry.list()) {
      const counts = await countRows(entry.tag).catch(() => null);
      out.push(describe(entry, counts));
    }
    return { status: 200, body: { repos: out } };
  });

  route("GET", "/api/v1/repos/:tag", async ({ params }) => {
    const tag = validateTag(params.tag);
    const counts = await countRows(tag);
    const entry = registry.get(tag);
    if (!entry) {
      if (counts.chunks === 0) throw new ApiError(404, "UNKNOWN_TAG", `No index named "${tag}".`);
      return { status: 200, body: { tag, registered: false, chunks: counts.chunks, graphRows: counts.graphRows } };
    }
    return { status: 200, body: describe(entry, counts) };
  });

  route("POST", "/api/v1/repos", async ({ req }) => {
    const body = await readJson(req);
    const tag = validateTag(body.tag);
    const root = validateRepoPath(body.repoPath, { allowRoots });
    const counts = await countRows(tag);
    if (counts.chunks === 0) throw new ApiError(404, "UNKNOWN_TAG", `No index named "${tag}".`);

    // Chunk sources are repo-relative; every sampled one must exist under the
    // chosen root, or the viewer would show another repo's files.
    const sources = await supabase(() => deps.sampleChunkSources(tag, 20));
    const missing = [];
    for (const source of sources) {
      try {
        resolveRepoFile(root, source);
      } catch {
        missing.push(source);
      }
    }
    if (missing.length > 0) {
      throw new ApiError(400, "ROOT_MISMATCH", "The folder does not contain the files this index was built from.", {
        hint: "Pick the folder that was passed to the index command.",
        details: { checked: sources.length, missing: missing.slice(0, 5) },
      });
    }

    // Written after the checks, but the reads above are async; re-read the entry now.
    const existing = registry.get(tag);
    if (existing?.state === "indexing") {
      throw new ApiError(409, "TAG_IN_USE", `"${tag}" is being indexed.`, { details: { tag } });
    }
    if (existing) {
      if (body.replace === undefined) {
        throw new ApiError(409, "ALREADY_REGISTERED", `A folder is already registered for "${tag}".`, {
          hint: "Send replace with the tag to overwrite it.",
          details: { tag, repoPath: existing.repoPath },
        });
      }
      if (body.replace !== tag) {
        throw new ApiError(400, "CONFIRM_MISMATCH", "replace must equal the tag to confirm overwriting.");
      }
    }
    const entry = registry.upsert(tag, {
      name: tag.replace(/-naive$/, ""),
      chunker: tag.endsWith("-naive") ? "naive" : "ast",
      repoPath: root,
      state: "ready",
      indexedAt: null, // unknown: the index may predate this registration
      attached: true,
      pid: null,
      lastJob: null,
      orphan: false,
    });
    return { status: 201, body: describe(entry, counts) };
  });

  route("GET", "/api/v1/repos/:tag/files", async ({ params }) => {
    const entry = await requireRoot(params.tag);
    return { status: 200, body: { tag: entry.tag, files: await getRepoFiles(entry.repoPath) } };
  });

  route("GET", "/api/v1/repos/:tag/file", async ({ params, query }) => {
    const entry = await requireRoot(params.tag);
    const rel = query.get("path");
    const abs = resolveRepoFile(entry.repoPath, rel);
    const stat = fs.statSync(abs);
    if (stat.size > MAX_FILE_BYTES) {
      throw new ApiError(413, "FILE_TOO_LARGE", "File is larger than 1 MB.", { details: { size: stat.size } });
    }
    const lineParam = (name) => {
      const v = query.get(name);
      if (v === null) return null;
      if (!/^\d+$/.test(v) || Number(v) < 1)
        throw new ApiError(400, "BAD_REQUEST", `${name} must be a positive integer.`);
      return Number(v);
    };
    const start = lineParam("start");
    const end = lineParam("end");

    const text = fs.readFileSync(abs, "utf8");
    const all = text.split("\n").map((l) => l.replace(/\r$/, ""));
    if (all.length > 0 && all[all.length - 1] === "") all.pop(); // trailing newline is not a line
    const total = all.length;
    // Clamp the range to the file.
    const startLine = total === 0 ? 0 : Math.min(Math.max(start ?? 1, 1), total);
    const endLine = total === 0 ? 0 : Math.min(Math.max(end ?? total, startLine), total);
    const lines = all.slice(Math.max(startLine - 1, 0), endLine).map((t, i) => ({ n: startLine + i, text: t }));

    // `indexedAt` is null for attached tags: staleness is unknown, not false.
    const stale = entry.indexedAt ? stat.mtimeMs > Date.parse(entry.indexedAt) : null;
    return {
      status: 200,
      body: {
        path: rel,
        language: LANGUAGES[path.extname(abs)] ?? path.extname(abs).slice(1),
        totalLines: total,
        startLine,
        endLine,
        lines,
        stale,
        indexedAt: entry.indexedAt,
      },
    };
  });

  route("GET", "/api/v1/repos/:tag/graph", async ({ params, query }) => {
    const tag = validateTag(params.tag);
    const symbol = query.get("symbol");
    const file = query.get("file");
    if (Boolean(symbol) === Boolean(file) || (symbol ?? file).length > 300) {
      throw new ApiError(400, "BAD_REQUEST", "Pass exactly one of symbol or file (max 300 characters).");
    }
    // `loadGraphRows` errors do not start with a known Supabase prefix, hence phase "supabase".
    const rows = await supabase(() => deps.loadGraphRows(tag));
    const warnings = [];
    if (rows.length === 0) {
      const { chunks } = await countRows(tag);
      if (chunks === 0) throw new ApiError(404, "UNKNOWN_TAG", `No index named "${tag}".`);
      warnings.push("NO_GRAPH_ROWS");
    }
    return { status: 200, body: { tag, ...neighbours(rows, symbol ? { symbol } : { file }), warnings } };
  });

  // ---- ask ----
  // One ask at a time (Ollama on CPU runs one generation). The lock is a
  // closure variable taken synchronously, before the first `await` after the
  // body is read, so two requests in the same tick cannot both pass.
  let activeAsk = null;

  const isAbortError = (err, signal) =>
    signal.aborted || err?.name === "AbortError" || /\babort(ed)?\b/i.test(err?.message ?? "");

  route("GET", "/api/v1/ask/status", async () => {
    const a = activeAsk;
    return {
      status: 200,
      body: { busy: Boolean(a), askId: a?.askId ?? null, tag: a?.tag ?? null, startedAt: a?.startedAt ?? null },
    };
  });

  route("POST", "/api/v1/ask/cancel", async ({ req }) => {
    const body = await readJson(req, { allowEmpty: true });
    if (body.askId !== undefined && typeof body.askId !== "string") {
      throw new ApiError(400, "BAD_REQUEST", "askId must be a string.");
    }
    const a = activeAsk;
    // Only cancel the ask the caller meant: a stale id must not kill a newer ask.
    if (!a || (body.askId !== undefined && body.askId !== a.askId)) return { status: 200, body: { cancelled: false } };
    a.controller.abort("cancel");
    return { status: 200, body: { cancelled: true, askId: a.askId } };
  });

  route("POST", "/api/v1/ask", async ({ req, res }) => {
    const controller = new AbortController();
    // Registered before the body is read. Disconnect is read from `res`
    // (`close` while not ended): on Node 22 a POST `req` emits `close` once its
    // body is consumed, which would cancel every ask at once.
    res.on("close", () => {
      if (!res.writableEnded) controller.abort("disconnect");
    });

    const body = await readJson(req); // the only await before admission
    const tag = validateTag(body.tag);
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (question.length < 1 || question.length > 2000) {
      throw new ApiError(400, "BAD_REQUEST", "question must be 1 to 2000 characters.");
    }
    const promptVersion = body.promptVersion ?? "cited";
    if (!PROMPT_VERSIONS.includes(promptVersion)) {
      throw new ApiError(400, "BAD_REQUEST", `promptVersion must be one of ${PROMPT_VERSIONS.join(", ")}.`);
    }

    // Synchronous admission: no await between these checks and taking the lock.
    const entry = registry.get(tag);
    if (entry?.orphan) {
      throw new ApiError(409, "ORPHAN_JOB", `An index process for "${tag}" survived a server restart.`, {
        hint: "Stop that process and restart the API.",
        details: { tag, pid: entry.pid },
      });
    }
    if (jobs.isTagReserved?.(tag) || entry?.state === "indexing") {
      throw new ApiError(409, "TAG_INDEXING", `"${tag}" is being indexed; its rows are being rebuilt.`, {
        details: { tag },
      });
    }
    if (activeAsk) {
      throw new ApiError(409, "BUSY", "Another question is being answered.", {
        hint: "Wait for it to finish or cancel it.",
        details: { tag: activeAsk.tag, askId: activeAsk.askId, startedAt: activeAsk.startedAt },
      });
    }
    const askId = randomUUID();
    const startedAt = new Date(now()).toISOString();
    activeAsk = { askId, tag, startedAt, controller };

    try {
      const counts = await countRows(tag);
      if (counts.chunks === 0) throw new ApiError(404, "UNKNOWN_TAG", `No index named "${tag}".`); // plain JSON, no stream
      if (controller.signal.aborted) return; // client left while counting

      const sse = openSse(res, { heartbeatMs: deps.heartbeatMs ?? 15000 });
      const t0 = now();
      const fail = (err, phase) => {
        if (controller.signal.aborted && controller.signal.reason === "disconnect") return; // nobody to tell
        if (isAbortError(err, controller.signal)) {
          sse.send("error", { code: "CANCELLED", message: "The answer was cancelled.", hint: null });
        } else {
          sse.send("error", toErrorBody(err, { phase, secrets, log }).body);
        }
      };

      try {
        const { docs, sources } = await inPhase("retrieve", () =>
          withRetry(() => deps.retrieveWithBreakdown(question, tag), {
            delayMs: 2000,
            ...retry,
            shouldRetry: isTransientSupabaseError,
          }),
        );
        if (controller.signal.aborted) return fail(new Error("aborted"), "retrieve");

        const warnings = [];
        if (counts.graphRows === 0) warnings.push("NO_GRAPH_ROWS");
        if (entry?.state === "partial") warnings.push("PARTIAL_INDEX");
        sse.send("retrieval", { askId, tag, promptVersion, sources, surfacedFiles: distinctFiles(docs), warnings });

        const llm = deps.createAskModel({ signal: controller.signal });
        let answer = "";
        for await (const text of deps.streamAnswer({ question, docs, promptVersion, llm, signal: controller.signal })) {
          if (controller.signal.aborted) break;
          answer += text;
          sse.send("token", { text });
        }
        if (controller.signal.aborted) return fail(new Error("aborted"), "generate");

        let citationCheck = null;
        let reason;
        if (entry?.repoPath) {
          try {
            const repoFiles = await getRepoFiles(entry.repoPath);
            citationCheck = analyzeAnswer({ answer, context: serializeContext(docs), repoFiles });
          } catch {
            reason = "REPO_NOT_FOUND";
          }
        } else {
          reason = "NO_REPO_ROOT";
        }
        const seconds = Math.round((now() - t0) / 1000);
        sse.send("done", { answer, seconds, citationCheck, ...(reason ? { reason } : {}) });
      } catch (err) {
        fail(err, err?.apiPhase ?? "generate");
      } finally {
        sse.close();
      }
    } finally {
      // Every path (error, cancel, disconnect, done) frees the lock.
      if (activeAsk?.askId === askId) activeAsk = null;
    }
  });

  // ---- index jobs ----
  const requireJobs = () => {
    if (!jobs.reserve) throw new ApiError(501, "NOT_IMPLEMENTED", "Index jobs are not available.");
    return jobs;
  };

  route("POST", "/api/v1/index-jobs", async ({ req }) => {
    const body = await readJson(req); // the only await before reservation
    const name = body.name;
    const chunker = body.chunker ?? "ast";
    const tag = deriveTag(name, chunker); // validates name and chunker
    if (body.replace !== undefined && body.replace !== tag) {
      throw new ApiError(400, "CONFIRM_MISMATCH", "replace must equal the tag being indexed.", { details: { tag } });
    }
    if (isProtectedTag(tag, dataset)) {
      throw new ApiError(
        409,
        "PROTECTED_TAG",
        `"${tag}" is the evaluation index and cannot be rebuilt through the API.`,
        {
          hint: `Re-index it from the command line: node src/cli.js index <repoPath> ${tag}`,
          details: { tag },
        },
      );
    }
    // Synchronous: no await between these checks and the reservation.
    if (activeAsk?.tag === tag) {
      throw new ApiError(409, "TAG_IN_USE", `A question is being answered on "${tag}".`, { details: { tag } });
    }
    const manager = requireJobs();
    const token = manager.reserve(tag); // JOB_RUNNING / ORPHAN_JOB

    try {
      const root = validateRepoPath(body.repoPath, { allowRoots });
      const counts = await countRows(tag);
      const exists = Boolean(registry.get(tag)) || counts.chunks > 0 || counts.graphRows > 0;
      if (exists && body.replace !== tag) {
        throw new ApiError(409, "TAG_EXISTS", `An index named "${tag}" already exists.`, {
          hint: "Send replace with the tag to confirm that its rows are deleted and rebuilt.",
          details: { tag, chunks: counts.chunks, graphRows: counts.graphRows },
        });
      }
      return { status: 202, body: { job: manager.start(token, { repoPath: root, name, chunker }) } };
    } catch (err) {
      token.release();
      throw err;
    }
  });

  route("GET", "/api/v1/index-jobs", async () => ({ status: 200, body: { jobs: requireJobs().list() } }));

  route("GET", "/api/v1/index-jobs/:id", async ({ params }) => ({
    status: 200,
    body: { job: requireJobs().get(params.id) },
  }));

  route("GET", "/api/v1/index-jobs/:id/events", async ({ params, res }) => {
    const manager = requireJobs();
    const job = manager.get(params.id); // 404 before the stream opens
    const sse = openSse(res, { heartbeatMs: deps.heartbeatMs ?? 15000 });
    // Replay the current state first so a late subscriber sees it.
    sse.send("progress", job);
    if (job.status !== "running") {
      sse.send("end", job);
      sse.close();
      return;
    }
    const unsubscribe = manager.subscribe(job.id, ({ type, data }) => {
      sse.send(type, data);
      if (type === "end") {
        unsubscribe();
        sse.close();
      }
    });
    sse.onDisconnect(unsubscribe);
  });

  route("DELETE", "/api/v1/index-jobs/:id", async ({ params }) => ({
    status: 200,
    body: { job: requireJobs().cancel(params.id), warnings: ["PARTIAL_TAG"] },
  }));

  // ---- eval data for the Lab tab (read-only) ----
  const evalRoute = (pattern, fn) =>
    route("GET", pattern, async (ctx) => {
      if (!deps.evalData) throw new ApiError(501, "NOT_IMPLEMENTED", "Eval data is not available.");
      return { status: 200, body: await fn(deps.evalData, ctx) };
    });
  evalRoute("/api/v1/eval/runs", (e) => ({ runs: e.listRuns() }));
  evalRoute("/api/v1/eval/runs/:id", (e, { params }) => e.getRun(params.id));
  evalRoute("/api/v1/eval/dataset", (e) => e.getDataset());
  evalRoute("/api/v1/eval/answers", (e) => ({ answerSets: e.listAnswerSets() }));
  evalRoute("/api/v1/eval/answers/:id", (e, { params }) => e.getAnswerSet(params.id));
  evalRoute("/api/v1/eval/review", (e) => e.getReview());

  /** Match `pathname` against the table; returns the route, its params and the methods seen. */
  function match(method, pathname) {
    const segs = pathname.split("/").filter(Boolean);
    const allowed = [];
    for (const r of routes) {
      if (r.parts.length !== segs.length) continue;
      const params = {};
      const ok = r.parts.every((p, i) => {
        if (p.startsWith(":")) {
          try {
            params[p.slice(1)] = decodeURIComponent(segs[i]);
          } catch {
            return false;
          }
          return true;
        }
        return p === segs[i];
      });
      if (!ok) continue;
      if (r.method === method) return { route: r, params, allowed };
      allowed.push(r.method);
    }
    return { route: null, params: {}, allowed };
  }

  return async function handle(req, res) {
    const errOpts = (err) => ({ phase: err?.apiPhase, secrets, log });
    try {
      checkHostAndOrigin(req, { getPort, allowedOrigins: getAllowedOrigins() });
      // The Host/Origin check passed, so any Origin here is allowed: echo it back.
      if (req.headers.origin) {
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
        res.setHeader("Vary", "Origin");
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
        });
        res.end();
        return;
      }
      const url = new URL(req.url, "http://localhost");
      const { route: r, params, allowed } = match(req.method, url.pathname);
      if (!r) {
        if (allowed.length > 0) {
          throw Object.assign(new ApiError(405, "METHOD_NOT_ALLOWED", `Use ${allowed.join(", ")} for this path.`), {
            allow: allowed.join(", "),
          });
        }
        throw new ApiError(404, "NOT_FOUND", "No such endpoint.");
      }
      const out = await r.handler({ req, res, params, query: url.searchParams, url, now });
      if (out) sendJson(res, out.status, out.body);
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      sendError(res, err, { ...errOpts(err), headers: err?.allow ? { Allow: err.allow } : {} });
    }
  };
}
