import "dotenv/config";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Agent, setGlobalDispatcher } from "undici";

// CPU generation takes minutes, so Node's default 5-minute headers/body
// timeouts on outbound calls (Ollama, Supabase) would kill slow-but-working
// requests. Same reason as src/cli.js. Server-side, SSE stays alive because
// `server.timeout` is 0 (no socket inactivity timeout, the default) and
// heartbeat comments flow; `server.requestTimeout` only bounds receiving the
// request, so it stays at its default.
setGlobalDispatcher(new Agent({ headersTimeout: 0, bodyTimeout: 0 }));

import { createSupabaseClient } from "../retrieval/vectorRetriever.js";
import { createAskModel, resolveOllamaBaseUrl, retrieveWithBreakdown, streamAnswer } from "../chain/qaChain.js";
import { loadGraphRows } from "../graph/loadGraphRows.js";
import { createApp, createRepoFileCache } from "./app.js";
import { createEvalData } from "./evalData.js";
import { defaultAllowedOrigins } from "./guards.js";
import { createJobManager } from "./jobs.js";
import { createRegistry } from "./registry.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const evalDir = path.join(root, "src", "eval");

const MODELS = ["llama3.1:8b", "nomic-embed-text"];

function readPort() {
  const raw = process.env.CORTEX_API_PORT ?? "3030";
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`CORTEX_API_PORT is not a port: ${raw}`);
  return port;
}
const list = (v) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const port = readPort();
const supabase = createSupabaseClient();
const secrets = [process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY].filter(Boolean);

// The API's own origins are always allowed; extra ones (e.g. a different
// Vite port) come from CORTEX_ALLOWED_ORIGINS.
const own = defaultAllowedOrigins(port).filter((o) => !o.endsWith(":5173"));
const allowedOrigins = process.env.CORTEX_ALLOWED_ORIGINS
  ? [...new Set([...own, ...list(process.env.CORTEX_ALLOWED_ORIGINS)])]
  : defaultAllowedOrigins(port);
const allowRoots = list(process.env.CORTEX_REPO_ROOTS);

const withTimeout = (p, ms = 3000) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms).unref())]);

const dataset = JSON.parse(fs.readFileSync(path.join(evalDir, "dataset.json"), "utf8"));
const registry = createRegistry();
const recovered = registry.recoverOnBoot();
const jobs = createJobManager({ registry, cliPath: path.join(root, "src", "cli.js"), cwd: root, secrets });
const getRepoFiles = createRepoFileCache();
const evalData = createEvalData({
  resultsDir: path.join(evalDir, "results"),
  answersDir: path.join(evalDir, "answers"),
  datasetPath: path.join(evalDir, "dataset.json"),
  getRepoFiles,
});

/** Exact row counts for a tag; head requests, so no rows travel. */
async function countRows(tag) {
  const count = async (table, column, value) => {
    const { count: n, error } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq(column, value);
    if (error) throw new Error(`failed to count ${table}: ${error.message}`);
    return n ?? 0;
  };
  const [chunks, graphRows] = await Promise.all([
    count("code_chunks", "metadata->>repo", tag),
    count("code_graph", "repo", tag),
  ]);
  return { chunks, graphRows };
}

/** Up to `n` distinct chunk source paths of a tag (for the attach-root check). */
async function sampleChunkSources(tag, n) {
  const { data, error } = await supabase
    .from("code_chunks")
    .select("source:metadata->>source")
    .eq("metadata->>repo", tag)
    .limit(200);
  if (error) throw new Error(`failed to sample chunk sources: ${error.message}`);
  return [...new Set((data ?? []).map((r) => r.source).filter(Boolean))].slice(0, n);
}

// Same URL resolution ChatOllama uses, so the probe checks the server the model will call.
async function probeOllama() {
  const res = await fetch(`${resolveOllamaBaseUrl()}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return { up: false };
  const names = ((await res.json()).models ?? []).map((m) => m.name);
  const models = Object.fromEntries(MODELS.map((m) => [m, names.some((n) => n === m || n.startsWith(`${m}:`))]));
  return { up: true, models };
}

async function probeSupabase() {
  const { error } = await withTimeout(
    supabase.from("code_graph").select("id", { count: "exact", head: true }).limit(1),
  );
  return { up: !error };
}

const server = http.createServer();
const app = createApp({
  registry,
  jobs,
  dataset,
  evalData,
  getRepoFiles,
  countRows,
  loadGraphRows: (tag) => loadGraphRows(supabase, tag),
  retrieveWithBreakdown,
  streamAnswer,
  createAskModel,
  probeOllama,
  probeSupabase,
  sampleChunkSources,
  getPort: () => server.address().port,
  allowedOrigins,
  allowRoots,
  secrets,
});
server.on("request", app);

function shutdown(signal) {
  console.log(`${signal}: shutting down`);
  jobs.shutdown(); // kill the index child first
  server.close(() => process.exit(0));
  server.closeAllConnections?.();
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

server.listen(port, "127.0.0.1", () => {
  const actual = server.address().port;
  console.log(`Cortex API listening on http://127.0.0.1:${actual}/api/v1`);
  console.log(`Allowed origins: ${allowedOrigins.join(", ")}`);
  if (allowRoots.length === 0) {
    console.log("CORTEX_REPO_ROOTS is not set: any existing absolute directory can be indexed or attached");
  } else {
    console.log(`CORTEX_REPO_ROOTS: ${allowRoots.join(", ")}`);
  }
  for (const c of recovered) console.log(`registry: ${c.tag} was left indexing -> ${c.outcome}`);
});
