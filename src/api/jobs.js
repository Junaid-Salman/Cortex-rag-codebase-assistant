import { spawn as nodeSpawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { ApiError, scrubSecrets } from "./errors.js";

const KEEP_JOBS = 20;
const STDERR_TAIL = 20;
const LOG_TAIL = 30;

/**
 * Turn one stdout line of `node src/cli.js index` into a progress stage.
 * The patterns are pinned to the exact `console.log` strings in
 * `src/ingest/buildIndex.js · buildIndex` (see `jobs.test.js`); they are not
 * anchored because some lines start with a check mark. Unknown lines return
 * null and are still passed through as `log` events, so a changed log line
 * degrades progress instead of failing the job.
 *
 * @param {string} line
 * @returns {{ stage: string, stats?: object } | null}
 */
export function parseProgressLine(line) {
  let m;
  if ((m = /Found (\d+) files/.exec(line))) return { stage: "scanning", stats: { files: +m[1] } };
  if ((m = /Split into (\d+) chunks/.exec(line))) return { stage: "embedding", stats: { chunks: +m[1] } };
  if ((m = /Indexed (\d+) chunks from (\d+) files/.exec(line))) {
    return { stage: "chunks-stored", stats: { chunks: +m[1], files: +m[2] } };
  }
  if (/Skipping code graph/.test(line)) return { stage: "done-naive" };
  if ((m = /Indexed (\d+) graph rows/.exec(line))) return { stage: "graph-stored", stats: { graphRows: +m[1] } };
  return null;
}

/**
 * Background index jobs. Each job runs `node src/cli.js index ...` as a child
 * process (argv array, never a shell), so the synchronous tree-sitter work
 * never blocks the server, `buildIndex` is not modified, and cancel is a
 * SIGTERM. Only one job runs at a time (Ollama embeddings + Supabase free tier).
 *
 * Re-indexing deletes the tag's rows first, so a tag is empty or partial for
 * the whole embedding time; `reserve` takes the tag synchronously so an ask or
 * a second job cannot start on it meanwhile.
 *
 * @param {object} opts
 * @param {{ get(tag: string): object|null, upsert(tag: string, patch: object): object }} opts.registry
 * @param {string} opts.cliPath absolute path of `src/cli.js`
 * @param {string} opts.cwd Cortex root, so the child's dotenv finds `.env`
 * @param {typeof nodeSpawn} [opts.spawn]
 * @param {() => number} [opts.now]
 * @param {string[]} [opts.secrets] scrubbed from every stored or emitted line
 */
export function createJobManager({ registry, cliPath, cwd, spawn = nodeSpawn, now = Date.now, secrets = [] }) {
  /** @type {Map<string, object>} */
  const jobs = new Map();
  const listeners = new Map(); // jobId -> Set<fn>
  let running = null; // { job, child }
  let reservedTag = null; // set synchronously by reserve(), cleared by start/release

  const scrub = (t) => scrubSecrets(t, { secrets });
  const iso = () => new Date(now()).toISOString();

  const snapshot = (job) => ({
    id: job.id,
    tag: job.tag,
    name: job.name,
    chunker: job.chunker,
    repoPath: job.repoPath,
    status: job.status,
    stage: job.stage,
    stats: { ...job.stats },
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    exitCode: job.exitCode,
    stderrTail: [...job.stderrTail],
    logTail: [...job.logTail],
    warnings: [...job.warnings],
  });

  function emit(job, type, data) {
    for (const fn of listeners.get(job.id) ?? []) fn({ type, data });
  }

  function remember(job) {
    jobs.set(job.id, job);
    while (jobs.size > KEEP_JOBS) {
      const oldest = [...jobs.keys()].find((id) => jobs.get(id).status !== "running");
      if (!oldest) break;
      jobs.delete(oldest);
      listeners.delete(oldest);
    }
  }

  function finish(job, status, { exitCode = null } = {}) {
    if (job.endedAt) return;
    // A cancel already fixed the status; the exit only closes the books.
    if (job.status === "running") job.status = status;
    job.exitCode = exitCode;
    job.endedAt = iso();
    if (job.status === "succeeded") {
      job.stage = "done";
      registry.upsert(job.tag, { state: "ready", indexedAt: iso(), pid: null, lastJob: job.id, orphan: false });
    } else {
      job.warnings = ["PARTIAL_TAG"];
      registry.upsert(job.tag, { state: "partial", pid: null, lastJob: job.id, orphan: false });
    }
    if (running?.job === job) running = null;
    emit(job, "end", snapshot(job));
  }

  function lineHandler(job, stream) {
    let buf = "";
    const handle = (raw) => {
      const line = scrub(raw.replace(/\r$/, ""));
      if (stream === "stderr") {
        job.stderrTail.push(line);
        if (job.stderrTail.length > STDERR_TAIL) job.stderrTail.shift();
      } else {
        const p = parseProgressLine(raw);
        if (p) {
          job.stage = p.stage;
          Object.assign(job.stats, p.stats);
          emit(job, "progress", snapshot(job));
        }
      }
      job.logTail.push(line);
      if (job.logTail.length > LOG_TAIL) job.logTail.shift();
      emit(job, "log", { stream, line });
    };
    return {
      push(chunk) {
        buf += chunk.toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (line.trim()) handle(line);
        }
      },
      flush() {
        if (buf.trim()) handle(buf);
        buf = "";
      },
    };
  }

  return {
    parseProgressLine,

    /** Is this tag held by a pending reservation, a running job, or an orphaned child? */
    isTagReserved(tag) {
      return reservedTag === tag || running?.job.tag === tag || Boolean(registry.get(tag)?.orphan);
    },

    activeJobFor(tag) {
      return running?.job.tag === tag ? snapshot(running.job) : null;
    },

    /**
     * Take the tag. Synchronous on purpose: callers invoke it with no `await`
     * between their checks and this call, so two requests cannot both pass.
     * Returns a token for `start`, or `release()` it on any failure.
     */
    reserve(tag) {
      const entry = registry.get(tag);
      if (entry?.orphan) {
        throw new ApiError(409, "ORPHAN_JOB", `An index process for "${tag}" survived a server restart.`, {
          hint: "Stop that process and restart the API.",
          details: { tag, pid: entry.pid },
        });
      }
      if (running || reservedTag) {
        throw new ApiError(409, "JOB_RUNNING", "Another index job is running.", {
          hint: "One job runs at a time; wait for it or cancel it.",
          details: { tag: running?.job.tag ?? reservedTag, jobId: running?.job.id ?? null },
        });
      }
      reservedTag = tag;
      let used = false;
      return {
        tag,
        release() {
          if (!used && reservedTag === tag) reservedTag = null;
          used = true;
        },
        _take() {
          used = true;
          if (reservedTag === tag) reservedTag = null;
        },
      };
    },

    /**
     * Spawn the child for a reserved tag.
     *
     * @param {{ tag: string, _take(): void, release(): void }} token
     * @param {{ repoPath: string, name: string, chunker: "ast"|"naive" }} spec `repoPath` already validated and real
     */
    start(token, { repoPath, name, chunker }) {
      const { tag } = token;
      const job = {
        id: randomUUID(),
        tag,
        name,
        chunker,
        repoPath,
        status: "running",
        stage: "starting",
        stats: {},
        startedAt: iso(),
        endedAt: null,
        exitCode: null,
        stderrTail: [],
        logTail: [],
        warnings: [],
        cancelled: false,
      };
      let child;
      try {
        child = spawn(process.execPath, [cliPath, "index", repoPath, tag, "--chunker", chunker], {
          cwd,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (err) {
        token.release();
        throw err;
      }
      token._take();
      running = { job, child };
      remember(job);
      registry.upsert(tag, {
        name,
        chunker,
        repoPath,
        state: "indexing",
        pid: child.pid ?? null,
        lastJob: job.id,
        attached: false,
        orphan: false,
      });

      const out = lineHandler(job, "stdout");
      const err = lineHandler(job, "stderr");
      child.stdout?.on("data", (c) => out.push(c));
      child.stderr?.on("data", (c) => err.push(c));
      child.on("error", (e) => {
        job.stderrTail.push(scrub(e.message));
        finish(job, "failed");
      });
      child.on("close", (code) => {
        out.flush();
        err.flush();
        finish(job, code === 0 ? "succeeded" : "failed", { exitCode: code });
      });
      return snapshot(job);
    },

    list: () => [...jobs.values()].map(snapshot).reverse(),

    get(id) {
      const job = jobs.get(id);
      if (!job) throw new ApiError(404, "NOT_FOUND", "No such job.");
      return snapshot(job);
    },

    /** Subscribe to `{ type: "progress"|"log"|"end", data }` events; returns an unsubscribe function. */
    subscribe(id, fn) {
      if (!jobs.has(id)) throw new ApiError(404, "NOT_FOUND", "No such job.");
      if (!listeners.has(id)) listeners.set(id, new Set());
      listeners.get(id).add(fn);
      return () => listeners.get(id)?.delete(fn);
    },

    /** SIGTERM the child; the tag is marked partial at once (its rows may be half written). */
    cancel(id) {
      const job = jobs.get(id);
      if (!job) throw new ApiError(404, "NOT_FOUND", "No such job.");
      if (job.status !== "running" || running?.job !== job) {
        throw new ApiError(409, "JOB_NOT_RUNNING", "The job is not running.", { details: { status: job.status } });
      }
      job.status = "cancelled";
      job.cancelled = true;
      job.warnings = ["PARTIAL_TAG"];
      registry.upsert(job.tag, { state: "partial", lastJob: "cancelled" });
      running.child.kill("SIGTERM");
      return snapshot(job);
    },

    /** Kill the running child (server shutdown) and mark its tag partial. */
    shutdown() {
      if (!running) return;
      const { job, child } = running;
      job.status = job.status === "running" ? "cancelled" : job.status;
      registry.upsert(job.tag, { state: "partial", pid: null, lastJob: "interrupted" });
      child.kill("SIGTERM");
    },
  };
}
