import { vi } from "vitest";

export const READY = (tag, extra = {}) => ({
  tag,
  registered: true,
  name: tag,
  chunker: "ast",
  repoPath: `/home/u/${tag}`,
  state: "ready",
  indexedAt: "2026-10-16T10:00:00.000Z",
  attached: false,
  chunks: 50,
  graphRows: 407,
  hasNaive: false,
  activeJob: null,
  protected: false,
  warnings: [],
  ...extra,
});

export const HEALTH_OK = {
  ok: true,
  ollama: { up: true, models: { "llama3.1:8b": true, "nomic-embed-text": true } },
  supabase: { up: true },
};

/**
 * Stub `fetch` for the shell's own calls. Returns a mutable `api` object: change `api.repos` / `api.health` between
 * ticks, or set `api.down = true` to make every call reject like a stopped API. `api.calls` lists requested URLs.
 * Extra routes (e.g. `/api/v1/ask`) go through `api.extra(url, init)`.
 */
export function stubApi({ repos = [], health = HEALTH_OK } = {}) {
  const api = {
    repos,
    health,
    down: false,
    jobs: [],
    askStatus: { busy: false, askId: null, tag: null, startedAt: null },
    extra: null,
    calls: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init) => {
      api.calls.push(url);
      if (api.down) throw new TypeError("Failed to fetch");
      if (url === "/api/v1/health") return new Response(JSON.stringify(api.health));
      if (url === "/api/v1/repos" && (init?.method ?? "GET") === "GET")
        return new Response(JSON.stringify({ repos: api.repos }));
      if (url === "/api/v1/index-jobs" && (init?.method ?? "GET") === "GET")
        return new Response(JSON.stringify({ jobs: api.jobs }));
      if (url === "/api/v1/ask/status") return new Response(JSON.stringify(api.askStatus));
      if (api.extra) return api.extra(url, init);
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
  return api;
}
